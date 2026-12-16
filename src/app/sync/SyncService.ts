import { Observable, type Preferences } from "../model/services";
import { safeLocalStorage, type KitchenData, type KitchenStore } from "../model/store";
import { DropboxClient, DropboxError, type DropboxAccount } from "./dropbox";
import {
  SyncFileError,
  decodeSyncFile,
  encodeSyncFile,
  fingerprint,
  hasOwnData,
  mergeKitchens,
  mergeSettings,
  withoutStartersMissingFrom,
  type SyncFile,
} from "./merge";

/** The one file Fridgely keeps in its folder in the user's Dropbox. */
export const SYNC_PATH = "/Fridgely/kitchen.json";
const STATE_KEY = "fridgely.sync";

export type SyncPhase =
  /** Not connected. */
  | "off"
  | "idle"
  | "syncing"
  /** Couldn't reach Dropbox; changes wait here until it can. */
  | "offline"
  | "error"
  /** First sync of this device, with food both here and in Dropbox: the user decides. */
  | "choose";

export interface SyncState {
  phase: SyncPhase;
  account: DropboxAccount | null;
  lastSynced: Date | null;
  message: string | null;
}

interface Remembered {
  /** The revision of the file as of the last sync. */
  lastRev: string | null;
  lastSyncedAt: number | null;
  /** True once this device has merged with the kitchen in Dropbox. */
  joined: boolean;
  /** Changes made here that Dropbox hasn't seen yet. */
  pending: boolean;
}

const fresh = (): Remembered => ({ lastRev: null, lastSyncedAt: null, joined: false, pending: false });

/**
 * Keeps the kitchen the same on every device connected to the same Dropbox. Syncs when
 * the app opens or comes back to the front, when the device comes back online, every
 * few minutes while open, and shortly after any change. Each sync downloads the file,
 * merges it with the kitchen here record by record, and saves the result back only if
 * nobody saved in between (otherwise it simply tries again).
 */
export class SyncService extends Observable {
  state: SyncState;
  private remembered: Remembered;
  private running = false;
  private again = false;
  private applying = false;
  private changes = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastSettings: string;

  constructor(
    private readonly store: KitchenStore,
    private readonly preferences: Preferences,
    readonly client: DropboxClient,
    private readonly storage: Storage | null = safeLocalStorage(),
  ) {
    super();
    this.remembered = this.load();
    this.lastSettings = JSON.stringify(preferences.syncedSettings);
    this.state = {
      phase: client.connected ? "idle" : "off",
      account: client.account,
      lastSynced: this.remembered.lastSyncedAt ? new Date(this.remembered.lastSyncedAt) : null,
      message: null,
    };
  }

  /** Starts listening for changes and for moments to sync. Returns a function that stops it. */
  start(): () => void {
    const unsubscribeStore = this.store.subscribe(() => this.noteLocalChange());
    const unsubscribePreferences = this.preferences.subscribe(() => {
      const settings = JSON.stringify(this.preferences.syncedSettings);
      if (settings === this.lastSettings) return;
      this.lastSettings = settings;
      this.noteLocalChange();
    });
    const soon = () => this.schedule(300);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        const since = Date.now() - (this.remembered.lastSyncedAt ?? 0);
        if (this.remembered.pending || since > 30_000) soon();
      } else if (this.remembered.pending) {
        void this.sync();
      }
    };
    const interval = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") this.schedule(0);
    }, 5 * 60_000);
    if (typeof window !== "undefined") {
      window.addEventListener("online", soon);
      document.addEventListener("visibilitychange", onVisibility);
    }
    if (this.client.connected) soon();
    return () => {
      unsubscribeStore();
      unsubscribePreferences();
      clearInterval(interval);
      if (typeof window !== "undefined") {
        window.removeEventListener("online", soon);
        document.removeEventListener("visibilitychange", onVisibility);
      }
      if (this.timer) clearTimeout(this.timer);
    };
  }

  // MARK: Connecting

  /** The address of Dropbox's sign-in page. Dropbox shows a code there for `connect`. */
  prepareSignIn(): Promise<string> {
    return this.client.prepareSignIn();
  }

  async connect(code: string): Promise<void> {
    await this.client.finishSignIn(code);
    this.remembered = { ...fresh(), pending: true };
    this.save();
    this.update({ phase: "idle", account: this.client.account, lastSynced: null, message: null });
    await this.sync();
  }

  /** Stops syncing on this device. The kitchen stays here and in Dropbox. */
  async disconnect(): Promise<void> {
    await this.client.signOut();
    this.remembered = fresh();
    this.save();
    this.pendingChoice = null;
    this.update({ phase: "off", account: null, lastSynced: null, message: null });
  }

  syncNow(): Promise<void> {
    return this.sync();
  }

  // MARK: The first sync with food on both sides

  private pendingChoice: { remote: SyncFile; rev: string } | null = null;

  /** Combine both kitchens, or replace this device's with the one in Dropbox. */
  async choose(choice: "combine" | "replace"): Promise<void> {
    const pending = this.pendingChoice;
    if (!pending) return;
    this.pendingChoice = null;
    this.update({ phase: "syncing" });
    if (choice === "replace") {
      this.apply(pending.remote.kitchen, pending.remote.settings);
      this.finish(pending.rev, this.changes);
      return;
    }
    this.remembered.joined = false;
    this.combineOnJoin = true;
    this.update({ phase: "idle" });
    await this.sync();
  }

  private combineOnJoin = false;

  // MARK: Syncing

  private noteLocalChange(): void {
    if (this.applying) return;
    this.changes += 1;
    if (!this.client.connected) return;
    if (!this.remembered.pending) {
      this.remembered.pending = true;
      this.save();
    }
    this.schedule(2500);
  }

  private schedule(delay: number): void {
    if (!this.client.connected) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.sync();
    }, delay);
  }

  private async sync(): Promise<void> {
    if (!this.client.connected) {
      if (this.state.phase !== "off") this.update({ phase: "off", account: null });
      return;
    }
    if (this.state.phase === "choose") return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.running = true;
    this.again = false;
    const changesAtStart = this.changes;
    this.update({ phase: "syncing", message: null });
    try {
      // Nothing new on either side: one small request and done.
      if (this.remembered.joined && !this.remembered.pending && this.remembered.lastRev) {
        const rev = await this.client.revision(SYNC_PATH);
        if (rev === this.remembered.lastRev) {
          this.finish(rev, changesAtStart);
          return;
        }
      }
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          await this.attempt(changesAtStart);
          return;
        } catch (error) {
          if (error instanceof DropboxError && error.kind === "conflict") continue;
          throw error;
        }
      }
      throw new DropboxError("other", "Another device kept saving at the same moment. Try again in a minute.");
    } catch (error) {
      this.fail(error);
    } finally {
      this.running = false;
      if (this.again) this.schedule(0);
    }
  }

  private async attempt(changesAtStart: number): Promise<void> {
    const file = await this.client.download(SYNC_PATH);
    if (!file) {
      // The first device: Dropbox gets this kitchen as it is.
      const kitchen = this.store.data;
      const rev = await this.client.upload(SYNC_PATH, encodeSyncFile({ kitchen, settings: this.preferences.syncedSettings }, new Date()), null);
      this.finish(rev, changesAtStart);
      return;
    }
    const remote = decodeSyncFile(file.text);
    let local: KitchenData = this.store.data;
    if (!this.remembered.joined) {
      if (!this.combineOnJoin && hasOwnData(local) && hasOwnData(remote.kitchen)) {
        this.pendingChoice = { remote, rev: file.rev };
        this.update({ phase: "choose" });
        return;
      }
      local = withoutStartersMissingFrom(remote.kitchen, local);
    }
    const kitchen = mergeKitchens(local, remote.kitchen, Date.now());
    const settings = mergeSettings(this.preferences.syncedSettings, remote.settings);
    this.apply(kitchen, settings);
    let rev = file.rev;
    const dropboxHasIt = fingerprint(kitchen) === fingerprint(remote.kitchen) && JSON.stringify(settings) === JSON.stringify(remote.settings);
    if (!dropboxHasIt) rev = await this.client.upload(SYNC_PATH, encodeSyncFile({ kitchen, settings }, new Date()), file.rev);
    this.finish(rev, changesAtStart);
  }

  /** Takes merged data without counting it as a change made here. */
  private apply(kitchen: KitchenData, settings: SyncFile["settings"]): void {
    this.applying = true;
    try {
      if (fingerprint(kitchen) !== fingerprint(this.store.data)) this.store.applyMerged(kitchen);
      if (JSON.stringify(settings) !== JSON.stringify(this.preferences.syncedSettings)) {
        this.preferences.applySyncedSettings(settings);
        this.lastSettings = JSON.stringify(this.preferences.syncedSettings);
      }
    } finally {
      this.applying = false;
    }
  }

  private finish(rev: string | null, changesAtStart: number): void {
    const now = Date.now();
    this.combineOnJoin = false;
    this.remembered = {
      lastRev: rev,
      lastSyncedAt: now,
      joined: true,
      pending: this.changes !== changesAtStart,
    };
    this.save();
    this.update({ phase: "idle", lastSynced: new Date(now), message: null, account: this.client.account });
    if (this.remembered.pending) this.schedule(1000);
  }

  private fail(error: unknown): void {
    if (error instanceof DropboxError) {
      if (error.kind === "offline") return this.update({ phase: "offline", message: null });
      if (error.kind === "signedOut") {
        this.remembered = fresh();
        this.save();
        return this.update({ phase: "off", account: null, lastSynced: null, message: error.message });
      }
      return this.update({ phase: "error", message: error.message });
    }
    if (error instanceof SyncFileError) return this.update({ phase: "error", message: error.message });
    this.update({ phase: "error", message: "Something went wrong while syncing." });
  }

  private update(changes: Partial<SyncState>): void {
    this.state = { ...this.state, ...changes };
    this.notify();
  }

  private load(): Remembered {
    try {
      const raw = JSON.parse(this.storage?.getItem(STATE_KEY) ?? "null") as Partial<Remembered> | null;
      if (!raw) return fresh();
      return {
        lastRev: typeof raw.lastRev === "string" ? raw.lastRev : null,
        lastSyncedAt: typeof raw.lastSyncedAt === "number" ? raw.lastSyncedAt : null,
        joined: raw.joined === true,
        pending: raw.pending === true,
      };
    } catch {
      return fresh();
    }
  }

  private save(): void {
    try {
      this.storage?.setItem(STATE_KEY, JSON.stringify(this.remembered));
    } catch {
      // Storage blocked: sync still works for this visit.
    }
  }
}
