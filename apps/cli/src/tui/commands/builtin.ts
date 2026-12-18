import {
  SlashCommandRegistry,
  type CliSlashCommandDefinition,
} from "./registry.js";

export function createBuiltinCommandRegistry(): SlashCommandRegistry {
  const definitions: CliSlashCommandDefinition[] = [
    {
      name: "new",
      description: "开启新对话（首句懒创建会话）",
      argumentHint: "[profile]",
      getArgumentCompletions(prefix, ctx) {
        const lower = prefix.toLowerCase();
        return ctx
          .getProfileNames()
          .filter((name) => name.toLowerCase().startsWith(lower))
          .map((name) => ({ value: name, label: name }));
      },
      async execute(args, ctx) {
        await ctx.newConversation(args || undefined);
      },
    },
    {
      name: "profile",
      description: "查看或切换助手 Profile",
      argumentHint: "[name]",
      getArgumentCompletions(prefix, ctx) {
        const lower = prefix.toLowerCase();
        return ctx
          .getProfileNames()
          .filter((name) => name.toLowerCase().startsWith(lower))
          .map((name) => ({ value: name, label: name }));
      },
      async execute(args, ctx) {
        await ctx.openProfilePicker(args || undefined);
      },
    },
    {
      name: "resume",
      aliases: ["conv", "sessions", "ls"],
      description: "打开历史会话列表（切换 / 置顶 / 重命名 / 删除）",
      execute(_args, ctx) {
        ctx.openConversationDrawer();
      },
    },
    {
      name: "rename",
      description: "重命名当前会话",
      argumentHint: "[title]",
      async execute(args, ctx) {
        await ctx.openRenameModal(args || undefined);
      },
    },
    {
      name: "pin",
      description: "置顶或取消置顶当前会话",
      async execute(_args, ctx) {
        await ctx.togglePinActive();
      },
    },
    {
      name: "delete",
      aliases: ["rm"],
      description: "删除当前会话（需确认）",
      execute(_args, ctx) {
        ctx.openDeleteConfirm();
      },
    },
    {
      name: "copy",
      description: "复制最后一条回复或最后一个代码块到剪贴板",
      argumentHint: "[code]",
      getArgumentCompletions(prefix) {
        const items = [
          { value: "code", label: "code", description: "仅复制最后一个代码块" },
        ];
        return items.filter((i) => i.value.startsWith(prefix.toLowerCase()));
      },
      execute(args, ctx) {
        const mode = args.trim().toLowerCase() === "code" ? "code" : "all";
        ctx.copyLastReply(mode);
      },
    },
    {
      name: "user",
      description: "切换开发态 X-User-ID 并持久化配置",
      argumentHint: "<user_id>",
      async execute(args, ctx) {
        await ctx.switchUser(args || undefined);
      },
    },
    {
      name: "server",
      description: "切换 MAgent-server 地址并重连",
      argumentHint: "<url>",
      async execute(args, ctx) {
        await ctx.switchServer(args || undefined);
      },
    },
    {
      name: "clear",
      description: "清空当前错误与输入框",
      execute(_args, ctx) {
        ctx.clearComposerAndError();
      },
    },
    {
      name: "help",
      description: "显示快捷键与命令速查表",
      execute(_args, ctx) {
        ctx.openHelp();
      },
    },
    {
      name: "quit",
      aliases: ["exit"],
      description: "优雅退出 MAgent CLI",
      async execute(_args, ctx) {
        await ctx.quit();
      },
    },
  ];

  return new SlashCommandRegistry(definitions);
}
