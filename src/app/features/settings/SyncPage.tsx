import { useEffect, useState } from "react";
import { useSync, useToast } from "../../AppContext";
import { syncedAgo } from "../../design/copy";
import { Icon } from "../../design/Icon";
import { ActionRow, BackButton, Button, ConfirmSheet, FieldRow, Section, SheetBar, SheetBody } from "../../design/ui";
import { DropboxError } from "../../sync/dropbox";
import type { SyncState } from "../../sync/SyncService";
import { canReadClipboard } from "../recipes/AssistantButtons";

/** Settings › Dropbox: connect, see how sync is doing, or disconnect. */
export function SyncPage() {
  const { state } = useSync();
  return (
    <>
      <SheetBar title="Dropbox" leading={<BackButton />} />
      <SheetBody>{state.phase === "off" ? <Connect /> : state.phase === "choose" ? <Choose /> : <Connected state={state} />}</SheetBody>
    </>
  );
}

function Connect() {
  const { sync, state } = useSync();
  const toaster = useToast();
  const [url, setURL] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(state.message);

  useEffect(() => {
    let live = true;
    sync.prepareSignIn().then(
      (address) => live && setURL(address),
      () => live && setError("This browser can't start a sign-in."),
    );
    return () => {
      live = false;
    };
  }, [sync]);

  const connect = async () => {
    if (code.trim() === "" || busy) return;
    setBusy(true);
    setError(null);
    try {
      await sync.connect(code);
      toaster.show("Connected to Dropbox", "cloud");
    } catch (failure) {
      setError(failure instanceof DropboxError ? failure.message : "Couldn't connect. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const paste = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) setCode(text);
    } catch {
      // Pasting by hand still works.
    }
  };

  return (
    <>
      <div className="sync-intro">
        <span className="sync-intro-icon" aria-hidden="true">
          <Icon name="cloud" size={30} />
        </span>
        <h2>Your kitchen on every device</h2>
        <p>Fridgely keeps one small file in its own folder in your Dropbox and syncs it whenever the app is open. It can't see anything else in your Dropbox, and there's no Fridgely account or server.</p>
      </div>

      <Section header="1. Allow Fridgely in Dropbox" footer="Sign in, tap Allow, and Dropbox shows a code. Copy it.">
        <div className="row sync-step">
          {url ? (
            <a className="button button-prominent is-wide" href={url} target="_blank" rel="noreferrer">
              <Icon name="globe" size={18} />
              Open Dropbox
            </a>
          ) : (
            <Button variant="prominent" wide disabled>
              Open Dropbox
            </Button>
          )}
        </div>
      </Section>

      <Section header="2. Paste the code here" footer={error ? <span className="sync-error">{error}</span> : "The code works once, for a few minutes."}>
        <FieldRow
          label="Code from Dropbox"
          value={code}
          onChange={setCode}
          placeholder="Code from Dropbox"
          autoCapitalize="none"
          enterKeyHint="go"
          onSubmit={connect}
        />
        {canReadClipboard ? (
          <ActionRow icon="paste" onClick={paste}>
            Paste
          </ActionRow>
        ) : null}
      </Section>

      <div className="sync-step">
        <Button variant="prominent" large wide disabled={code.trim() === "" || busy} onClick={connect}>
          {busy ? "Connecting…" : "Connect"}
        </Button>
      </div>
    </>
  );
}

/** The first sync of this device, with food both here and in Dropbox. */
function Choose() {
  const { sync } = useSync();
  const [confirmingReplace, setConfirmingReplace] = useState(false);
  return (
    <>
      <div className="sync-intro">
        <span className="sync-intro-icon" aria-hidden="true">
          <Icon name="cloud" size={30} />
        </span>
        <h2>Your Dropbox already has a kitchen</h2>
        <p>This device has food of its own. Put the two together, or use the kitchen from Dropbox instead of what's here?</p>
      </div>
      <Section footer="Putting them together keeps everything from both.">
        <ActionRow icon="sync" onClick={() => void sync.choose("combine")}>
          Combine both kitchens
        </ActionRow>
        <ActionRow icon="cloud" onClick={() => setConfirmingReplace(true)}>
          Use the kitchen in Dropbox
        </ActionRow>
      </Section>
      <Section>
        <ActionRow onClick={() => void sync.disconnect()}>Don't sync this device</ActionRow>
      </Section>
      {confirmingReplace ? (
        <ConfirmSheet
          title="Use the kitchen in Dropbox?"
          message="The food, list and recipes on this device are replaced by the ones in Dropbox."
          confirmTitle="Use Dropbox's kitchen"
          onConfirm={() => void sync.choose("replace")}
          onClose={() => setConfirmingReplace(false)}
        />
      ) : null}
    </>
  );
}

function Connected({ state }: { state: SyncState }) {
  const { sync } = useSync();
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);
  // "5 minutes ago" moves on by itself. Sync times are wall-clock moments, so this reads
  // the real time rather than the app's day.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => setNow(new Date()), [state.lastSynced]);

  const status =
    state.phase === "syncing"
      ? "Syncing…"
      : state.phase === "offline"
        ? "Offline. Changes sync when you're back online."
        : state.phase === "error"
          ? (state.message ?? "Couldn't sync.")
          : state.lastSynced
            ? `Synced ${syncedAgo(state.lastSynced, now)}`
            : "Ready to sync";

  return (
    <>
      <Section footer="Changes sync on their own whenever Fridgely is open and online, on every device connected to this Dropbox.">
        <div className="row sync-account">
          <Icon name="cloud" size={22} />
          <span className="sync-account-text">
            <span className="row-title">{state.account?.name ?? "Dropbox"}</span>
            {state.account?.email ? <span className="row-caption">{state.account.email}</span> : null}
          </span>
        </div>
        <div className={`row sync-status${state.phase === "error" ? " is-error" : ""}`} role="status" aria-live="polite">
          {status}
        </div>
        <ActionRow icon="sync" onClick={() => void sync.syncNow()} disabled={state.phase === "syncing"}>
          Sync now
        </ActionRow>
      </Section>
      <Section footer="Your kitchen stays on this device and in your Dropbox; they just stop syncing.">
        <ActionRow destructive onClick={() => setConfirmingDisconnect(true)}>
          Disconnect Dropbox
        </ActionRow>
      </Section>
      {confirmingDisconnect ? (
        <ConfirmSheet
          title="Disconnect Dropbox?"
          message="This device stops syncing. Nothing is deleted here or in Dropbox."
          confirmTitle="Disconnect"
          onConfirm={() => void sync.disconnect()}
          onClose={() => setConfirmingDisconnect(false)}
        />
      ) : null}
    </>
  );
}
