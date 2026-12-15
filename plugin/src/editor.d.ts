import type { EditorView } from "@codemirror/view";
import type { EditorPosition } from "obsidian";

// Desktop editor extensions used for atomic inserts and link hit testing.
declare module "obsidian" {
  interface Editor {
    cm: EditorView;
    posAtMouse?(event: MouseEvent): EditorPosition | null;
    getClickableTokenAt?(pos: EditorPosition): { text: string } | null;
  }
}
