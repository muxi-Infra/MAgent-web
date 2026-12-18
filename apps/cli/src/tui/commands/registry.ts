import type { AutocompleteItem, SlashCommand } from "@mariozechner/pi-tui";

export interface ParsedSlashCommand {
  name: string;
  args: string;
}

export interface SlashCommandContext {
  newConversation(profileName?: string): Promise<void> | void;
  openProfilePicker(profileName?: string): Promise<void> | void;
  openConversationDrawer(): void;
  openRenameModal(title?: string): Promise<void> | void;
  togglePinActive(): Promise<void> | void;
  openDeleteConfirm(): void;
  copyLastReply(mode: "all" | "code"): void;
  switchUser(userId?: string): Promise<void> | void;
  switchServer(url?: string): Promise<void> | void;
  clearComposerAndError(): void;
  openHelp(): void;
  quit(): Promise<void> | void;
  notify(message: string): void;
  getProfileNames(): string[];
}

export interface CliSlashCommandDefinition {
  name: string;
  aliases?: string[];
  description: string;
  argumentHint?: string;
  getArgumentCompletions?: (
    prefix: string,
    ctx: SlashCommandContext,
  ) => AutocompleteItem[] | null;
  execute(args: string, ctx: SlashCommandContext): Promise<void> | void;
}

export function parseSlashCommand(raw: string): ParsedSlashCommand | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) return null;
  const body = trimmed.slice(1);
  if (!body) return null;
  const spaceIdx = body.search(/\s/);
  if (spaceIdx === -1) {
    return { name: body.toLowerCase(), args: "" };
  }
  return {
    name: body.slice(0, spaceIdx).toLowerCase(),
    args: body.slice(spaceIdx).trim(),
  };
}

export class SlashCommandRegistry {
  private readonly commands: CliSlashCommandDefinition[];
  private readonly byName = new Map<string, CliSlashCommandDefinition>();

  constructor(commands: CliSlashCommandDefinition[]) {
    this.commands = commands;
    for (const cmd of commands) {
      this.byName.set(cmd.name.toLowerCase(), cmd);
      for (const alias of cmd.aliases ?? []) {
        this.byName.set(alias.toLowerCase(), cmd);
      }
    }
  }

  get(name: string): CliSlashCommandDefinition | undefined {
    return this.byName.get(name.toLowerCase());
  }

  list(): CliSlashCommandDefinition[] {
    return this.commands;
  }

  toPiSlashCommands(ctx: SlashCommandContext): SlashCommand[] {
    return this.commands.map((cmd) => ({
      name: cmd.name,
      description: cmd.argumentHint
        ? `${cmd.argumentHint} — ${cmd.description}`
        : cmd.description,
      argumentHint: cmd.argumentHint,
      getArgumentCompletions: cmd.getArgumentCompletions
        ? (prefix) => cmd.getArgumentCompletions!(prefix, ctx)
        : undefined,
    }));
  }

  async execute(raw: string, ctx: SlashCommandContext): Promise<boolean> {
    const parsed = parseSlashCommand(raw);
    if (!parsed) return false;
    const def = this.get(parsed.name);
    if (!def) {
      ctx.notify(`未知命令 /${parsed.name}，输入 /help 查看可用命令`);
      return true;
    }
    await def.execute(parsed.args, ctx);
    return true;
  }
}
