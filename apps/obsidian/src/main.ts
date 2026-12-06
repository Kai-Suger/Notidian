import {
  FuzzySuggestModal,
  Modal,
  Notice,
  Plugin,
  PluginSettingTab,
  SecretComponent,
  Setting,
  TFile,
  addIcon,
} from "obsidian";
import type { App } from "obsidian";
import { PROVIDER_PRESETS, appendSuggestion, readSource } from "@notidian/core";
import type { MergeResult, Source } from "@notidian/core";
import { evidenceLink, findEvidence } from "./evidence";
import type { Evidence } from "./evidence";
import { requestOrganizeSuggestion, testObsidianModel } from "./organize/generator";
import { findDuplicateSourceNotes, isAllowedPath, rankTopicCandidates } from "./vault/search";

interface Settings {
  endpoint: string;
  model: string;
  secretName: string;
  excludedFolders: string;
}

interface CitationItem {
  label: string;
  markdown: string;
  externalUrl?: string;
  internalPath?: string;
}

interface Suggestion {
  id: string;
  addition: string;
  citations: CitationItem[];
}

const defaults: Settings = {
  endpoint: "https://api.deepseek.com",
  model: "deepseek-v4-flash",
  secretName: "",
  excludedFolders: "",
};

const RIBBON_ICON_ID = "notidian";
const RIBBON_ICON_SVG =
  '<path d="M12 26a8 8 0 0 1 8-8h18l9 10h33a8 8 0 0 1 8 8v38a8 8 0 0 1-8 8H20a8 8 0 0 1-8-8V26Z" fill="none" stroke="currentColor" stroke-width="7" stroke-linejoin="round"/>' +
  '<path d="M65 44l4 10.5L79.5 58.5 69 62.5 65 73l-4-10.5-10.5-4L61 54.5 65 44Z" fill="currentColor"/>';

export default class NotidianPlugin extends Plugin {
  settings: Settings = { ...defaults };
  private activeModal?: Modal;

  async onload() {
    this.settings = { ...defaults, ...((await this.loadData()) ?? {}) };
    addIcon(RIBBON_ICON_ID, RIBBON_ICON_SVG);
    this.addSettingTab(new SettingsTab(this.app, this));
    this.addRibbonIcon(RIBBON_ICON_ID, "整理当前资料", () => {
      void this.organizeActive();
    });
    this.addCommand({
      id: "organize-note",
      name: "整理当前资料",
      callback: () => {
        void this.organizeActive();
      },
    });
  }

  onunload() {
    this.activeModal?.close();
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  getApiKey(): string | null {
    if (!this.settings.secretName) return null;
    if (!this.app.secretStorage || typeof this.app.secretStorage.getSecret !== "function") {
      return null;
    }
    return this.app.secretStorage.getSecret(this.settings.secretName);
  }

  private allowed(file: TFile): boolean {
    return isAllowedPath(file.path, this.settings.excludedFolders);
  }

  private async organizeActive() {
    try {
      const sourceFile = this.app.workspace.getActiveFile();
      if (!sourceFile || sourceFile.extension !== "md") throw new Error("请先打开一篇从 Notidian 导入的笔记");
      if (!this.allowed(sourceFile)) throw new Error("这篇笔记位于已排除的文件夹");
      const markdown = await this.app.vault.read(sourceFile);
      const source = readSource(markdown);
      if (!source) throw new Error("这篇笔记没有可识别的来源，请打开导入的资料笔记");
      const evidence = findEvidence(markdown, source);
      if (!evidence.length) throw new Error("这篇资料还没有可比较的内容");
      const duplicates = findDuplicateSourceNotes(this.app, sourceFile, source.id, this.settings.excludedFolders);
      if (duplicates.length) {
        new Notice("提示：库内已存在同源资料笔记：" + duplicates.map((f) => f.basename).join("、"), 6_000);
      }
      await this.pickTopic(sourceFile, source, evidence, duplicates);
    } catch (error) {
      new Notice(error instanceof Error ? error.message : "打开笔记失败");
    }
  }

  private async pickTopic(sourceFile: TFile, source: Source, evidence: Evidence[], duplicates: TFile[]) {
    const candidates = rankTopicCandidates(this.app, sourceFile, this.settings.excludedFolders).map(({ file }) => file);
    if (!candidates.length) throw new Error("请先创建一篇可作为整理目标的主题笔记");
    const modal = new TopicPicker(this.app, candidates, (target) => {
      void this.openSuggestion(sourceFile, target, source, evidence, duplicates);
    });
    this.activeModal?.close();
    this.activeModal = modal;
    modal.open();
  }

  private async openSuggestion(
    sourceFile: TFile,
    target: TFile,
    source: Source,
    evidence: Evidence[],
    duplicates: TFile[],
  ) {
    try {
      if (!this.allowed(sourceFile) || !this.allowed(target)) throw new Error("资料或主题笔记位于已排除的文件夹");
      const snapshot = await this.app.vault.read(target);
      const modal = new SuggestionModal(
        this.app,
        sourceFile,
        target,
        snapshot,
        evidence,
        duplicates,
        (currentSnapshot, selectedEvidence) =>
          this.generate(sourceFile, target, currentSnapshot, source, selectedEvidence),
      );
      this.activeModal = modal;
      modal.open();
    } catch (error) {
      new Notice(error instanceof Error ? error.message : "无法打开目标笔记");
    }
  }

  private async generate(
    sourceFile: TFile,
    target: TFile,
    snapshot: string,
    source: Source,
    evidence: Evidence[],
  ): Promise<Suggestion> {
    if (!this.allowed(sourceFile) || !this.allowed(target)) throw new Error("资料或主题笔记位于已排除的文件夹");
    if (!evidence.length) throw new Error("请至少选择一条资料摘录");

    const generated = await requestOrganizeSuggestion({
      config: { endpoint: this.settings.endpoint, model: this.settings.model },
      apiKey: this.getApiKey(),
      targetTitle: target.basename,
      targetSnapshot: snapshot,
      sourceTitle: sourceFile.basename,
      excerpts: evidence.map(({ id, text }) => ({ id, text })),
    });

    if (sourceFile === target || !this.allowed(sourceFile) || !this.allowed(target)) {
      throw new Error("笔记状态已改变，请重新打开");
    }

    const usedIds = new Set(generated.evidenceIds);
    const used = evidence.filter((item) => usedIds.has(item.id));
    const sourceNoteLink = this.app.fileManager.generateMarkdownLink(sourceFile, target.path);
    const seenMarkdown = new Set<string>([sourceNoteLink]);
    const citations: CitationItem[] = [
      {
        label: "原笔记 · " + sourceFile.basename,
        markdown: sourceNoteLink,
        internalPath: sourceFile.path,
      },
    ];
    for (const item of used) {
      const md = evidenceLink(source, item);
      if (seenMarkdown.has(md)) continue;
      seenMarkdown.add(md);
      const external = /^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/u.exec(md);
      citations.push({
        label: external ? external[1]! : md,
        markdown: md,
        externalUrl: external?.[2],
      });
    }

    return {
      id: generated.id,
      addition: generated.addition,
      citations,
    };
  }
}

class TopicPicker extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private readonly candidates: TFile[],
    private readonly choose: (file: TFile) => void,
  ) {
    super(app);
    this.setPlaceholder("选择要补充的主题笔记");
  }
  getItems() {
    return this.candidates;
  }
  getItemText(file: TFile) {
    return file.path.replace(/\.md$/u, "");
  }
  onChooseItem(file: TFile) {
    this.choose(file);
  }
}

class SuggestionModal extends Modal {
  private closed = false;
  private processing = false;
  private generation = 0;
  private selectedIds: Set<string>;
  private currentSnapshot: string;

  constructor(
    app: App,
    private readonly sourceFile: TFile,
    private readonly target: TFile,
    snapshot: string,
    private readonly evidence: Evidence[],
    private readonly duplicates: TFile[],
    private readonly generate: (snapshot: string, selectedEvidence: Evidence[]) => Promise<Suggestion>,
  ) {
    super(app);
    this.currentSnapshot = snapshot;
    this.selectedIds = new Set(evidence.map((e) => e.id));
  }

  onOpen() {
    this.titleEl.setText("并入主题笔记");
    this.contentEl.addClass("notidian-suggestion");
    this.renderStart();
  }

  onClose() {
    this.closed = true;
    this.generation += 1;
    this.contentEl.empty();
  }

  private renderStart(message?: string) {
    this.contentEl.empty();
    this.contentEl.createEl("p", { text: "目标主题 · " + this.target.path, cls: "notidian-meta" });
    this.contentEl.createEl("p", { text: "来源资料 · " + this.sourceFile.path, cls: "notidian-meta" });
    if (this.duplicates.length) {
      this.contentEl.createEl("p", {
        text: "注意：库内还有同源资料笔记（" + this.duplicates.map((f) => f.basename).join("、") + "）",
        cls: "notidian-warning",
      });
    }
    this.contentEl.createEl("p", { text: "勾选要交给模型比较的摘录（共 " + this.evidence.length + " 条）：" });

    const controls = this.contentEl.createDiv({ cls: "notidian-excerpt-controls" });
    const selectAllBtn = controls.createEl("button", { text: "全选", attr: { type: "button" } });
    const clearBtn = controls.createEl("button", { text: "清空", attr: { type: "button" } });

    const list = this.contentEl.createDiv({ cls: "notidian-excerpt-list" });
    const checkboxes: HTMLInputElement[] = [];
    for (const item of this.evidence) {
      const row = list.createEl("label", { cls: "notidian-excerpt-item" });
      const cb = row.createEl("input", { type: "checkbox" });
      cb.checked = this.selectedIds.has(item.id);
      cb.addEventListener("change", () => {
        if (cb.checked) this.selectedIds.add(item.id);
        else this.selectedIds.delete(item.id);
      });
      checkboxes.push(cb);
      row.createSpan({ text: `[${item.id}] ${item.text.slice(0, 120)}${item.text.length > 120 ? "…" : ""}` });
    }

    selectAllBtn.addEventListener("click", () => {
      this.selectedIds = new Set(this.evidence.map((e) => e.id));
      checkboxes.forEach((cb) => {
        cb.checked = true;
      });
    });
    clearBtn.addEventListener("click", () => {
      this.selectedIds.clear();
      checkboxes.forEach((cb) => {
        cb.checked = false;
      });
    });

    if (message) this.contentEl.createEl("p", { text: message, cls: "notidian-status" });
    new Setting(this.contentEl)
      .addButton((button) =>
        button
          .setButtonText("生成建议")
          .setCta()
          .onClick(() => {
            void this.request();
          }),
      )
      .addButton((button) => button.setButtonText("取消").onClick(() => this.close()));
  }

  private async request(refreshSnapshot = false) {
    if (this.processing || this.closed) return;
    const chosenEvidence = this.evidence.filter((e) => this.selectedIds.has(e.id));
    if (!chosenEvidence.length) {
      this.renderStart("请至少勾选一条摘录");
      return;
    }
    this.processing = true;
    const generation = ++this.generation;
    this.contentEl.empty();
    this.contentEl.createEl("p", { text: "正在比较资料和主题笔记…" });
    new Setting(this.contentEl).addButton((button) => button.setButtonText("取消").onClick(() => this.close()));
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      if (refreshSnapshot) {
        this.currentSnapshot = await this.app.vault.read(this.target);
      }
      const limited = new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("模型响应超时，请检查设置或重试")), 60_000);
      });
      const suggestion = await Promise.race([this.generate(this.currentSnapshot, chosenEvidence), limited]);
      if (!this.closed && generation === this.generation) this.preview(suggestion);
    } catch (error) {
      if (!this.closed && generation === this.generation) {
        this.renderStart(error instanceof Error ? error.message : "生成建议失败");
      }
    } finally {
      if (timeout) clearTimeout(timeout);
      this.processing = false;
    }
  }

  private preview(suggestion: Suggestion, staleWarning = false) {
    this.contentEl.empty();
    this.contentEl.createEl("p", { text: "将追加到 " + this.target.path, cls: "notidian-meta" });

    if (staleWarning) {
      const warn = this.contentEl.createDiv({ cls: "notidian-warning" });
      warn.createSpan({ text: "目标笔记在生成预览后发生了变化。请点击「刷新预览」重新读取目标笔记，或重新生成。" });
    }

    const editor = this.contentEl.createEl("textarea", { cls: "notidian-preview-editor" });
    editor.value = suggestion.addition;
    editor.rows = 8;

    const linksHeading = this.contentEl.createEl("p", { text: "来源引用（点击可跳转）：", cls: "notidian-meta" });
    linksHeading.style.marginBottom = "4px";

    const linksList = this.contentEl.createEl("ul", { cls: "notidian-citations" });
    for (const citation of suggestion.citations) {
      const row = linksList.createEl("li");
      if (citation.externalUrl) {
        row.createEl("a", {
          text: citation.label,
          href: citation.externalUrl,
          attr: { target: "_blank", rel: "noreferrer" },
        });
      } else if (citation.internalPath) {
        const anchor = row.createEl("a", { text: citation.label, href: "#" });
        anchor.addEventListener("click", (event) => {
          event.preventDefault();
          void this.app.workspace.openLinkText(citation.internalPath!, this.target.path, true);
        });
      } else {
        row.setText(citation.label);
      }
    }

    const setting = new Setting(this.contentEl);

    if (staleWarning) {
      setting.addButton((button) =>
        button
          .setButtonText("刷新预览")
          .setCta()
          .onClick(() => {
            void this.request(true);
          }),
      );
    }

    setting.addButton((button) =>
      button
        .setButtonText("追加到笔记")
        .setCta()
        .onClick(async () => {
          if (this.processing) return;
          const editedText = editor.value.trim();
          if (!editedText) {
            new Notice("建议正文不能为空");
            return;
          }
          button.setDisabled(true);
          this.processing = true;
          try {
            const state: { result?: MergeResult } = {};
            const finalSuggestion = {
              id: suggestion.id,
              addition: editedText,
              links: suggestion.citations.map((c) => c.markdown),
            };
            await this.app.vault.process(this.target, (current) => {
              const change = appendSuggestion(current, this.currentSnapshot, finalSuggestion);
              state.result = change;
              return change.markdown;
            });
            if (state.result?.status === "stale") {
              this.processing = false;
              this.preview({ ...suggestion, addition: editedText }, true);
              return;
            }
            new Notice(state.result?.status === "already-applied" ? "这条建议已在笔记中" : "建议已追加");
            this.close();
          } catch (error) {
            new Notice(error instanceof Error ? error.message : "写入失败");
            button.setDisabled(false);
          } finally {
            this.processing = false;
          }
        }),
    );

    setting.addButton((button) =>
      button.setButtonText("重新生成").onClick(() => {
        void this.request(true);
      }),
    );

    setting.addButton((button) => button.setButtonText("取消").onClick(() => this.close()));
  }
}

class SettingsTab extends PluginSettingTab {
  constructor(
    app: App,
    private readonly plugin: NotidianPlugin,
  ) {
    super(app, plugin);
  }

  display() {
    const root = this.containerEl;
    root.empty();

    new Setting(root)
      .setName("服务商预设")
      .setDesc("选择常用模型服务自动填充接口地址和默认模型")
      .addDropdown((dropdown) => {
        dropdown.addOption("", "— 选择预设 —");
        for (const preset of PROVIDER_PRESETS) {
          if (preset.id === "custom") continue;
          dropdown.addOption(preset.id, preset.name);
        }
        dropdown.onChange(async (value) => {
          const preset = PROVIDER_PRESETS.find((p) => p.id === value);
          if (!preset) return;
          this.plugin.settings.endpoint = preset.endpoint;
          this.plugin.settings.model = preset.model;
          await this.plugin.saveSettings();
          this.display();
        });
      });

    new Setting(root)
      .setName("服务地址")
      .setDesc("OpenAI 兼容的 API 地址")
      .addText((field) =>
        field.setValue(this.plugin.settings.endpoint).onChange(async (value) => {
          this.plugin.settings.endpoint = value.trim();
          await this.plugin.saveSettings();
        }),
      );

    new Setting(root).setName("模型").addText((field) =>
      field.setValue(this.plugin.settings.model).onChange(async (value) => {
        this.plugin.settings.model = value.trim();
        await this.plugin.saveSettings();
      }),
    );

    const keySetting = new Setting(root)
      .setName("API Key")
      .setDesc("从 Obsidian 的密钥管理中选择或创建密钥");

    if (this.app.secretStorage && typeof this.app.secretStorage.getSecret === "function") {
      keySetting.addComponent((element) =>
        new SecretComponent(this.app, element).setValue(this.plugin.settings.secretName).onChange(async (value) => {
          this.plugin.settings.secretName = value ?? "";
          await this.plugin.saveSettings();
        }),
      );
    } else {
      keySetting.setDesc("当前 Obsidian 版本不支持 SecretStorage，请升级至 1.11.4 或更高版本。");
    }

    new Setting(root)
      .setName("测试模型连接")
      .setDesc("向已配置的接口发送一次轻量级测试请求")
      .addButton((button) =>
        button.setButtonText("测试连接").onClick(async () => {
          button.setDisabled(true);
          try {
            await testObsidianModel(
              { endpoint: this.plugin.settings.endpoint, model: this.plugin.settings.model },
              this.plugin.getApiKey(),
            );
            new Notice("模型连接正常");
          } catch (error) {
            new Notice(error instanceof Error ? error.message : "连接测试失败");
          } finally {
            button.setDisabled(false);
          }
        }),
      );

    new Setting(root)
      .setName("排除文件夹")
      .setDesc("每行填写一个相对笔记库的文件夹路径")
      .addTextArea((field) =>
        field.setValue(this.plugin.settings.excludedFolders).onChange(async (value) => {
          this.plugin.settings.excludedFolders = value;
          await this.plugin.saveSettings();
        }),
      );
  }
}
