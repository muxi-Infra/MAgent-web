import {
  Input,
  Key,
  SelectList,
  matchesKey,
  type Component,
  type Focusable,
  type SelectItem,
} from "@mariozechner/pi-tui";
import type { Conversation, Profile } from "@muxi/agent-client/vanilla";
import { renderBoxedPanel } from "../layout/lines.js";
import type { CliTheme } from "../theme.js";

export class ConversationDrawerOverlay implements Component {
  private readonly list: SelectList;
  private readonly theme: CliTheme;
  private readonly conversations: Conversation[];
  private readonly onSelectNew: () => void;
  private readonly onPin?: (conv: Conversation) => void;
  private readonly onRename?: (conv: Conversation) => void;
  private readonly onDelete?: (conv: Conversation) => void;
  private readonly onCancel: () => void;

  constructor(options: {
    conversations: Conversation[];
    activeConversationId: string | null;
    theme: CliTheme;
    onSelectNew: () => void;
    onSelectConversation: (id: string) => void;
    onPin?: (conv: Conversation) => void;
    onRename?: (conv: Conversation) => void;
    onDelete?: (conv: Conversation) => void;
    onCancel: () => void;
  }) {
    this.theme = options.theme;
    this.conversations = options.conversations;
    this.onSelectNew = options.onSelectNew;
    this.onPin = options.onPin;
    this.onRename = options.onRename;
    this.onDelete = options.onDelete;
    this.onCancel = options.onCancel;

    const items: SelectItem[] = [
      {
        value: "__new__",
        label: "+ 新建对话",
        description: "开启草稿会话",
      },
      ...options.conversations.map((conv) => ({
        value: conv.id,
        label: `${conv.pinned ? "★ " : ""}${conv.title.trim() || "新对话"}`,
        description: conv.profile,
      })),
    ];

    this.list = new SelectList(items, 12, options.theme.selectList);
    if (options.activeConversationId) {
      const idx = items.findIndex((i) => i.value === options.activeConversationId);
      if (idx >= 0) this.list.setSelectedIndex(idx);
    }

    this.list.onSelect = (item) => {
      if (item.value === "__new__") {
        options.onSelectNew();
      } else {
        options.onSelectConversation(item.value);
      }
    };
    this.list.onCancel = options.onCancel;
  }

  private getSelectedConversation(): Conversation | null {
    const item = this.list.getSelectedItem();
    if (!item || item.value === "__new__") return null;
    return this.conversations.find((c) => c.id === item.value) ?? null;
  }

  handleInput(data: string): void {
    if (
      matchesKey(data, Key.escape) ||
      matchesKey(data, Key.ctrl("r")) ||
      matchesKey(data, Key.ctrl("b"))
    ) {
      this.onCancel();
      return;
    }
    if (data === "n") {
      this.onSelectNew();
      return;
    }
    const selected = this.getSelectedConversation();
    if (selected) {
      if (data === "p" && this.onPin) {
        this.onPin(selected);
        return;
      }
      if (data === "r" && this.onRename) {
        this.onRename(selected);
        return;
      }
      if (data === "d" && this.onDelete) {
        this.onDelete(selected);
        return;
      }
    }
    this.list.handleInput(data);
  }

  invalidate(): void {
    this.list.invalidate();
  }

  render(width: number): string[] {
    const innerWidth = Math.max(16, width - 4);
    return renderBoxedPanel({
      title: "历史会话 (/resume)",
      bodyLines: this.list.render(innerWidth),
      width,
      borderColor: this.theme.borderFocused,
      titleColor: this.theme.accentBold,
      footerHint: this.theme.dim(
        "↑↓ 选择 · Enter 打开 · p 置顶 · r 重命名 · d 删除 · Esc 关闭",
      ),
    });
  }
}

export class ProfilePickerOverlay implements Component {
  private readonly list: SelectList;
  private readonly theme: CliTheme;
  private readonly onCancel: () => void;

  constructor(options: {
    profiles: Profile[];
    selectedProfile: string;
    theme: CliTheme;
    onSelect: (profileName: string) => void;
    onCancel: () => void;
  }) {
    this.theme = options.theme;
    this.onCancel = options.onCancel;

    const items: SelectItem[] = options.profiles.map((p) => ({
      value: p.name,
      label: p.display_name ? `${p.display_name} (${p.name})` : p.name,
      description: p.model || p.description,
    }));

    this.list = new SelectList(items, 10, options.theme.selectList);
    const currentIdx = items.findIndex(
      (i) => i.value === options.selectedProfile,
    );
    if (currentIdx >= 0) this.list.setSelectedIndex(currentIdx);

    this.list.onSelect = (item) => options.onSelect(item.value);
    this.list.onCancel = options.onCancel;
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.escape)) {
      this.onCancel();
      return;
    }
    this.list.handleInput(data);
  }

  invalidate(): void {
    this.list.invalidate();
  }

  render(width: number): string[] {
    const innerWidth = Math.max(16, width - 4);
    const body =
      this.list.getSelectedItem() === null
        ? [this.theme.muted("暂无可用 Profile")]
        : this.list.render(innerWidth);
    return renderBoxedPanel({
      title: "选择助手 Profile",
      bodyLines: body,
      width,
      borderColor: this.theme.borderFocused,
      titleColor: this.theme.accentBold,
      footerHint: this.theme.dim("↑/↓ 选择 · Enter 切换 · Esc 取消"),
    });
  }
}

export class RenameModalOverlay implements Component, Focusable {
  focused = false;
  private readonly input: Input;
  private readonly theme: CliTheme;
  private readonly onCancel: () => void;

  constructor(options: {
    initialTitle: string;
    theme: CliTheme;
    onConfirm: (nextTitle: string) => void;
    onCancel: () => void;
  }) {
    this.theme = options.theme;
    this.onCancel = options.onCancel;
    this.input = new Input();
    this.input.setValue(options.initialTitle);
    this.input.onSubmit = (val) => {
      const trimmed = val.trim();
      if (trimmed) {
        options.onConfirm(trimmed);
      } else {
        options.onCancel();
      }
    };
    this.input.onEscape = options.onCancel;
  }

  handleInput(data: string): void {
    if (matchesKey(data, Key.escape)) {
      this.onCancel();
      return;
    }
    this.input.handleInput(data);
  }

  invalidate(): void {
    this.input.invalidate();
  }

  render(width: number): string[] {
    this.input.focused = this.focused;
    const innerWidth = Math.max(16, width - 4);
    const inputLines = this.input.render(innerWidth);
    return renderBoxedPanel({
      title: "重命名会话",
      bodyLines: [this.theme.dim("输入新标题:"), "", ...inputLines],
      width,
      borderColor: this.theme.borderFocused,
      titleColor: this.theme.accentBold,
      footerHint: this.theme.dim("Enter 保存 · Esc 取消"),
    });
  }
}

export class ConfirmModalOverlay implements Component {
  private readonly title: string;
  private readonly message: string;
  private readonly theme: CliTheme;
  private readonly onConfirm: () => void;
  private readonly onCancel: () => void;

  constructor(options: {
    title: string;
    message: string;
    theme: CliTheme;
    onConfirm: () => void;
    onCancel: () => void;
  }) {
    this.title = options.title;
    this.message = options.message;
    this.theme = options.theme;
    this.onConfirm = options.onConfirm;
    this.onCancel = options.onCancel;
  }

  handleInput(data: string): void {
    if (
      matchesKey(data, Key.enter) ||
      data === "y" ||
      data === "Y"
    ) {
      this.onConfirm();
      return;
    }
    if (matchesKey(data, Key.escape) || data === "n" || data === "N") {
      this.onCancel();
    }
  }

  invalidate(): void {}

  render(width: number): string[] {
    return renderBoxedPanel({
      title: this.title,
      bodyLines: ["", this.message, ""],
      width,
      borderColor: this.theme.warning,
      titleColor: this.theme.warning,
      footerHint: this.theme.dim("Enter / y 确认 · Esc / n 取消"),
    });
  }
}

export class HelpOverlay implements Component {
  private readonly theme: CliTheme;
  private readonly onClose: () => void;

  constructor(options: { theme: CliTheme; onClose: () => void }) {
    this.theme = options.theme;
    this.onClose = options.onClose;
  }

  handleInput(data: string): void {
    if (
      matchesKey(data, Key.escape) ||
      matchesKey(data, Key.enter) ||
      data === "q" ||
      data === "?"
    ) {
      this.onClose();
    }
  }

  invalidate(): void {}

  render(width: number): string[] {
    const t = this.theme;
    const rows = [
      t.accentBold("全局快捷键"),
      `  ${t.bold("滚轮 / Shift+↑↓")} 随时上下滚动对话流（可点击 Jump to bottom 回底）`,
      `  ${t.bold("PgUp / PgDn")}    或 Ctrl+U / Ctrl+D 翻页滚动；Ctrl+End 回底`,
      `  ${t.bold("Ctrl+R")}         打开历史会话列表（切换 / 置顶 / 重命名 / 删除）`,
      `  ${t.bold("Ctrl+N")}         开启新对话（首句懒创建会话）`,
      `  ${t.bold("Ctrl+O")}         展开/折叠思考过程 (reasoning)`,
      `  ${t.bold("Ctrl+T")}         展开/折叠工具调用详情 (tool)`,
      `  ${t.bold("Esc / Ctrl+C")}   流式生成时精准中止；空闲时 Ctrl+C 退出`,
      "",
      t.accentBold("内置 Slash 命令（支持 / 自动补全）"),
      `  ${t.bold("/resume")}        历史会话列表  ${t.bold("/new [profile]")} 新建会话`,
      `  ${t.bold("/profile [name]")} 切换 Profile ${t.bold("/rename [title]")} 重命名当前会话`,
      `  ${t.bold("/pin")}           置顶切换      ${t.bold("/delete")}         删除当前会话`,
      `  ${t.bold("/copy [code]")}   复制回复/代码 ${t.bold("/user <id>")}      切换用户`,
      `  ${t.bold("/server <url>")}  切换服务地址  ${t.bold("/quit")}           退出程序`,
    ];
    return renderBoxedPanel({
      title: "MAgent CLI 帮助",
      bodyLines: rows,
      width,
      borderColor: this.theme.borderFocused,
      titleColor: this.theme.accentBold,
      footerHint: this.theme.dim("按 Esc / Enter / q 关闭"),
    });
  }
}
