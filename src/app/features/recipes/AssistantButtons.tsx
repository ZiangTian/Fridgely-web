import { useEffect, useRef, useState } from "react";
import { Icon } from "../../design/Icon";
import { ActionRow } from "../../design/ui";

/**
 * Assistants the import prompts can be pasted into. Fridgely only opens their websites;
 * it never sends anything to them itself.
 */
const assistants = [
  { id: "gemini", name: "Gemini", url: "https://gemini.google.com/app" },
  { id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com/" },
  { id: "claude", name: "Claude", url: "https://claude.ai/new" },
] as const;

/** Copies text, falling back to a hidden text area where the clipboard API isn't available. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the older way.
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  (document.querySelector("dialog[open]") ?? document.body).appendChild(area);
  area.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  area.remove();
  return copied;
}

/** Whether this browser lets a button read the clipboard. */
export const canReadClipboard = typeof navigator !== "undefined" && !!navigator.clipboard && typeof navigator.clipboard.readText === "function";

/** "Copy the prompt", which says "Prompt copied" for a moment after. */
export function useCopiedFlag(): [boolean, () => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);
  const flag = () => {
    setCopied(true);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 2000);
  };
  return [copied, flag];
}

/** The copy button, then one button per assistant: each copies the prompt, then opens the assistant. */
export function AssistantButtons({ prompt }: { prompt: () => string }) {
  const [copied, flag] = useCopiedFlag();

  const copy = async () => {
    if (await copyToClipboard(prompt())) flag();
  };

  return (
    <>
      <ActionRow icon={copied ? "check" : "copy"} onClick={copy}>
        {copied ? "Prompt copied" : "Copy the prompt"}
      </ActionRow>
      <div className="row assistant-row">
        {assistants.map((assistant) => (
          <button
            key={assistant.id}
            type="button"
            className="button button-glass assistant-button"
            aria-label={`Copy the prompt and open ${assistant.name}`}
            onClick={() => {
              // Start the copy while this page has focus, then open the assistant while
              // the tap still counts as the user's action.
              const copying = copy();
              window.open(assistant.url, "_blank", "noopener,noreferrer");
              void copying;
            }}
          >
            <span>{assistant.name}</span>
            <Icon name="external" size={13} />
          </button>
        ))}
      </div>
    </>
  );
}
