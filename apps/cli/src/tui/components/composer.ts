import {
  CombinedAutocompleteProvider,
  Editor,
  type SlashCommand,
  type TUI,
} from "@mariozechner/pi-tui";
import type { CliTheme } from "../theme.js";

export class Composer {
  readonly editor: Editor;
  private readonly theme: CliTheme;

  constructor(options: {
    tui: TUI;
    theme: CliTheme;
    slashCommands: SlashCommand[];
    onSubmit: (text: string) => void;
    onChange?: (text: string) => void;
  }) {
    this.theme = options.theme;
    this.editor = new Editor(options.tui, options.theme.editor, {
      paddingX: 1,
      autocompleteMaxVisible: 6,
    });
    const provider = new CombinedAutocompleteProvider(
      options.slashCommands,
      process.cwd(),
      null,
    );
    this.editor.setAutocompleteProvider(provider);
    this.editor.onSubmit = (text) => {
      options.onSubmit(text);
    };
    this.editor.onChange = options.onChange;
  }

  setFocused(focused: boolean): void {
    this.editor.focused = focused;
    this.editor.borderColor = focused
      ? this.theme.borderFocused
      : this.theme.border;
  }

  setDisabled(disabled: boolean): void {
    this.editor.disableSubmit = disabled;
  }

  getText(): string {
    return this.editor.getText();
  }

  setText(text: string): void {
    this.editor.setText(text);
  }

  addToHistory(text: string): void {
    this.editor.addToHistory(text);
  }

  isShowingAutocomplete(): boolean {
    return this.editor.isShowingAutocomplete();
  }

  handleInput(data: string): void {
    this.editor.handleInput(data);
  }

  render(width: number): string[] {
    return this.editor.render(Math.max(10, width));
  }

  invalidate(): void {
    this.editor.invalidate();
  }
}
