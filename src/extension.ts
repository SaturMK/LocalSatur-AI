import * as path from "path";
import * as vscode from "vscode";

import { randomUUID } from "crypto";

import {
    appendFile,
    mkdir
} from "fs/promises";

import { OllamaClient, ChatMessage } from "./ollama/client";
import { WorkspaceTools } from "./tools/workspace";
import { WorkspaceContext } from "./workspace/context";
import { WorkspaceService } from "./workspace/workspace-service";
import { VSCodeContextTools } from "./tools/vscode-context";
import { ToolManager } from "./agent/tools";
import { CommandEngine } from "./tools/command-engine";
import {
    AgentActivity,
    AgentEngine,
    ExecutionStatus
} from "./agent/engine";
import { bumpWorkspaceRevision } from "./agent/tool-guard";
import { LocalSaturDiffProvider } from "./agent/diff-provider";
import { AIProviderManager } from "./providers/manager";
import { getModelSetting } from "./providers/config";
import {
    getConfiguredProviderModel
} from "./providers/custom-providers";
import { resolveProviderModels } from "./providers/models";
import {
    createUnknownCapabilityReport,
    ModelCapabilityService
} from "./providers/model-capability.service";
import { ProviderCredentialsService } from "./providers/credentials";
import { ApiKeyStore } from "./providers/secrets";
import { McpManager, McpServerStatus } from "./mcp/manager";
import {
    REA_DOCS_URL,
    ReaIntegrationService,
    ReaStatus
} from "./rea/service";
import {
    PHP_DOCS_URL,
    PhpIntegrationService,
    PhpStatus
} from "./php/service";
import { getChatHtml } from "./webview/chat";
import {
    ApprovalRequest,
    PermissionController,
    PermissionMode
} from "./agent/permissions";
import {
    isChangedFileEntry,
    recordChangedFile
} from "./agent/changed-files";
import {
    FileEditProposal
} from "./agent/edit";
import {
    ChatSessionSnapshot,
    ChatMessageTurn,
    MAX_SESSION_MESSAGES,
    MAX_SESSIONS,
    normalizeChatMessage,
    sanitizeSessions,
    sessionTitleFromMessage,
    summarizeSessions
} from "./agent/sessions";

/**
 * Convert persisted ChatMessageTurn[] into the ChatMessage[] shape
 * expected by the agent engine provider layer. Turn metadata (id,
 * turnId, timestamp) is not part of the provider message contract.
 */
function turnsToChatMessages(
    turns: ChatMessageTurn[]
): ChatMessage[] {
    return turns.map(turn => ({
        role: turn.role,
        content: turn.content,
        tool_calls: turn.tool_calls as
            | import("./ollama/client").OllamaToolCall[]
            | undefined,
        tool_name: turn.tool_name
    }));
}
import {
    ExecutionCheckpoint,
    ExecutionCheckpointStore,
    recordAppliedProposalInCheckpoint,
    summarizeCheckpoint
} from "./agent/checkpoints";
import {
    TaskProgress,
    TaskProgressSnapshot
} from "./agent/task-state";
import {
    readExecutionSettings
} from "./agent/execution";
import {
    stopReasonUserLabel,
    translateActivity
} from "./agent/user-progress";
import {
    AgentActivityEvent,
    LiveActivitySnapshot
} from "./agent/activity-events";
import {
    BackgroundCommandMonitor
} from "./tools/background-command-monitor";
import {
    ProviderCanceledError,
    ProviderIdleTimeoutError,
    ProviderTimeoutError
} from "./providers/http";

/**
 * Turn a provider/runtime failure into a clear, recoverable chat
 * message. Timeouts are the common case: the user must see that the
 * request stopped instead of watching an indefinite "Thinking" state.
 */
function friendlyChatError(error: unknown): string {
    const raw =
        error instanceof Error ? error.message : String(error);

    if (
        error instanceof ProviderTimeoutError ||
        error instanceof ProviderIdleTimeoutError ||
        /timed?\s*out|timeout/i.test(raw)
    ) {
        return "The provider timed out before responding. The request was stopped and is no longer running. You can try again or switch to another model or provider.";
    }

    if (
        error instanceof ProviderCanceledError ||
        /was canceled|was cancelled|aborted/i.test(raw)
    ) {
        return "Request canceled. No unapproved changes were applied.";
    }

    return raw || "The request failed before the assistant could respond.";
}

interface ChatAttachment {
    name: string;
    type: string;
    size: number;
    content: string;
    /**
     * "text" (injected into the prompt as a text block) or
     * "base64" (image data, sent to vision-capable models).
     * Absent means "text" (older webviews).
     */
    encoding?: string;
}

const MAX_TEXT_ATTACHMENT_SIZE =
    1024 * 1024;

const MAX_IMAGE_ATTACHMENT_SIZE =
    4 * 1024 * 1024;

const MAX_TOTAL_ATTACHMENT_SIZE =
    5 * 1024 * 1024;

/**
 * Wall-clock watchdog for the whole model-discovery round-trip in the
 * extension host. Individual provider fetches already carry their own
 * deadlines (30s connect/headers + 30s body read = 60s worst case), so
 * this must sit comfortably above that total to avoid killing a slow
 * but valid load; it only exists to resolve the UI when a deadline
 * mechanism fails to fire. A genuinely blocked connection still fails
 * clearly at the 30s fetch deadline, not here.
 */
const MODEL_LOAD_WATCHDOG_MS =
    75_000;

const CHANGED_FILES_STATE_KEY =
    "localsatur.changedFiles";

/** Legacy single-conversation keys, read only for migration (PRD FR-012). */
const CONVERSATION_STATE_KEY =
    "localsatur.conversationHistory";

const SESSIONS_STATE_KEY =
    "localsatur.sessions";

const ACTIVE_SESSION_STATE_KEY =
    "localsatur.activeSessionId";

interface AttachmentContext {
    /** Prompt text: the user message plus inline text attachments. */
    prompt: string;
    /**
     * Image attachments as raw base64 (no data URL prefix), for
     * vision-capable models.
     */
    images: string[];
}

/**
 * Build the model input from the user's message and attachments.
 * Text attachments are inlined into the prompt as labeled blocks;
 * image attachments are returned separately as base64 payloads.
 */
export function buildAttachmentContext(
    content: string,
    rawAttachments: unknown
): AttachmentContext {
    if (!Array.isArray(rawAttachments) || rawAttachments.length === 0) {
        return { prompt: content, images: [] };
    }

    const attachments =
        rawAttachments as ChatAttachment[];

    let totalSize = 0;

    const textBlocks: string[] = [];
    const images: string[] = [];

    attachments.forEach(
        attachment => {
            if (!attachment || typeof attachment !== "object") {
                throw new Error(
                    "Invalid attachment data."
                );
            }

            if (
                typeof attachment.name !== "string" ||
                typeof attachment.content !== "string" ||
                typeof attachment.size !== "number"
            ) {
                throw new Error(
                    "Invalid attachment data."
                );
            }

            const isImage =
                attachment.encoding === "base64" ||
                (typeof attachment.type === "string" &&
                    attachment.type.startsWith("image/"));

            const maxSize = isImage
                ? MAX_IMAGE_ATTACHMENT_SIZE
                : MAX_TEXT_ATTACHMENT_SIZE;

            if (attachment.size > maxSize) {
                throw new Error(
                    `Attachment "${attachment.name}" is too large. ` +
                    `The maximum size is ${isImage ? 4 : 1} MB per file.`
                );
            }

            totalSize += attachment.size;

            if (totalSize > MAX_TOTAL_ATTACHMENT_SIZE) {
                throw new Error(
                    "The total attachment size is too large. " +
                    "The maximum is 5 MB per message."
                );
            }

            if (isImage) {
                images.push(attachment.content);
                return;
            }

            textBlocks.push(
                [
                    `--- ${attachment.name} ---`,
                    attachment.type
                        ? `Type: ${attachment.type}`
                        : "",
                    attachment.content,
                    `--- End ${attachment.name} ---`
                ]
                    .filter(Boolean)
                    .join("\n")
            );
        }
    );

    const blocks: string[] = [
        content,
        textBlocks.length > 0
            ? ["Attached files:", ...textBlocks].join("\n")
            : ""
    ];

    // Let the model know images are present even when it cannot
    // render them (no vision capability), instead of silently
    // dropping the reference.
    if (images.length > 0) {
        blocks.push(
            images.length === 1
                ? "An image is attached to this message."
                : `${images.length} images are attached to this message.`
        );
    }

    return {
        prompt: blocks
            .filter((value, index) =>
                index === 0 || value !== ""
            )
            .join("\n\n"),
        images
    };
}

// =============================================================
// ACTIVATION
// =============================================================

/**
 * Module-level handle so deactivation stops the managed REA server
 * even if subscription disposal order changes.
 */
let activeReaService:
    ReaIntegrationService | undefined;

/**
 * Module-level handle so deactivation stops the managed PHP server
 * independently of the REA lifecycle.
 */
let activePhpService:
    PhpIntegrationService | undefined;

/**
 * Module-level handle so deactivation cancels a run still in flight
 * and rejects its pending approval cards, mirroring the REA handle
 * above.
 */
let activeChatView:
    LocalSaturChatViewProvider | undefined;

export function activate(
    context: vscode.ExtensionContext
): void {
    console.log("LocalSatur AI activating...");

    // Register core commands before any initialization that may fail.
    // The provider is assigned later, but command availability must
    // never depend on optional provider or integration startup.
    context.subscriptions.push(
        vscode.commands.registerCommand(
            "localsatur.newConversation",
            async () => {
                if (!activeChatView) {
                    await vscode.commands.executeCommand(
                        "workbench.view.extension.localsatur"
                    );
                    return;
                }

                await activeChatView.newConversation();
            }
        ),
        vscode.commands.registerCommand(
            "localsatur.stopGeneration",
            () => {
                activeChatView?.stopGeneration();
            }
        ),
        vscode.commands.registerCommand(
            "localsatur.openSettings",
            async () => {
                await vscode.commands.executeCommand(
                    "workbench.action.openSettings",
                    "localsatur"
                );
            }
        ),
        vscode.commands.registerCommand(
            "localsatur.chat:send",
            async (text?: string) => {
                const content =
                    typeof text === "string"
                        ? text.trim()
                        : "";

                if (!content) {
                    await vscode.commands.executeCommand(
                        "workbench.view.extension.localsatur"
                    );
                    return;
                }

                if (!activeChatView) {
                    await vscode.commands.executeCommand(
                        "workbench.view.extension.localsatur"
                    );
                    return;
                }

                activeChatView.sendChatText(content);
            }
        )
    );

    // =========================================================
    // WORKSPACE
    // =========================================================

    /*
     * WorkspaceContext is the single source of truth for the active
     * project. Tools resolve the root lazily through it, so switching
     * folders in a multi-root workspace retargets the agent without
     * rebuilding anything.
     */
    const workspaceContext = new WorkspaceContext();

    context.subscriptions.push(workspaceContext);

    /*
     * A task-scoped search cache is only safe while the workspace is
     * unchanged. Save/create/delete/rename invalidate it; agent edits
     * also bump the revision from the tool layer.
     */
    context.subscriptions.push(
        vscode.workspace.onDidSaveTextDocument(() => {
            bumpWorkspaceRevision();
        }),
        vscode.workspace.onDidCreateFiles(() => {
            bumpWorkspaceRevision();
        }),
        vscode.workspace.onDidDeleteFiles(() => {
            bumpWorkspaceRevision();
        }),
        vscode.workspace.onDidRenameFiles(() => {
            bumpWorkspaceRevision();
        })
    );

    const workspaceRoot = (): string | undefined =>
        workspaceContext.getRoot();

    const workspaceService =
        new WorkspaceService();

    const workspaceTools =
        new WorkspaceTools(
            workspaceContext,
            workspaceService
        );

    // =========================================================
    // VS CODE EDITOR CONTEXT
    // =========================================================

    const vscodeContext =
        new VSCodeContextTools(
            workspaceContext
        );

    // =========================================================
    // OLLAMA
    // =========================================================

    const ollama =
        new OllamaClient();

    // =========================================================
    // AI PROVIDERS
    // =========================================================

    ApiKeyStore.init(context.secrets);

    const providerManager =
        new AIProviderManager();

    const providerCredentials =
        new ProviderCredentialsService(
            providerManager
        );

    // =========================================================
    // TOOL MANAGER
    // =========================================================

    const mcpManager = new McpManager();

    /*
     * Pre-edit backups live in the extension's global storage,
     * outside the workspace (audit S5). The directory is created
     * on demand by ToolManager before each backup write.
     */
    const backupDirectory =
        vscode.Uri.joinPath(
            context.globalStorageUri,
            "backups"
        ).fsPath;

    const commandEngine =
        new CommandEngine();

    const toolManager =
        new ToolManager(
            workspaceTools,
            vscodeContext,
            backupDirectory,
            mcpManager,
            commandEngine
        );

    // =========================================================
    // REA INTEGRATION (optional, independently managed)
    // =========================================================

    /*
     * REA is registered as a managed MCP server on the shared
     * McpManager, so its discovered tools reach the existing agent
     * through the same mcp__<server>__<tool> path. The service owns
     * only the process it starts.
     */
    const reaService =
        new ReaIntegrationService(
            mcpManager,
            context.globalStorageUri.fsPath
        );

    activeReaService = reaService;

    // Restore a previously enabled connection without blocking
    // activation; the UI receives the real state when it arrives.
    void reaService.initialize().catch(error => {
        console.error(
            "LocalSatur AI: REA initialization failed:",
            error instanceof Error ? error.message : String(error)
        );
    });

    context.subscriptions.push(
        new vscode.Disposable(() => reaService.dispose())
    );

    // =========================================================
    // PHP REVERSE ENGINEERING (optional, independent from REA)
    // =========================================================

    /*
     * PHP is a separate managed MCP server (`php`) with its own
     * enable switch and its own tool namespace. It reuses the shared
     * McpManager so its discovered tools reach the same agent, and it
     * never touches the REA registration.
     */
    const phpService =
        new PhpIntegrationService(
            mcpManager,
            context.extensionUri.fsPath,
            context.globalStorageUri.fsPath
        );

    activePhpService = phpService;

    void phpService.initialize().catch(error => {
        console.error(
            "LocalSatur AI: PHP initialization failed:",
            error instanceof Error ? error.message : String(error)
        );
    });

    context.subscriptions.push(
        new vscode.Disposable(() => phpService.dispose())
    );

    // Discover MCP tools in the background; the agent never blocks
    // on this and servers that fail stay offline (PRD FR-020).
    void mcpManager.refreshShared().catch(() => undefined);

    context.subscriptions.push(
        new vscode.Disposable(() => mcpManager.dispose())
    );

    // =========================================================
    // AGENT ENGINE
    // =========================================================

    /*
     * Execution checkpoints live in workspaceState, alongside the
     * existing session store, so they survive VS Code restarts.
     */
    const checkpointStore =
        new ExecutionCheckpointStore(
            context.workspaceState
        );

    const agent =
        new AgentEngine(
            ollama,
            toolManager,
            providerManager,
            checkpointStore
        );

    // =========================================================
    // LOCALSATUR AI SECONDARY SIDEBAR VIEW
    // =========================================================

    const chatViewProvider =
        new LocalSaturChatViewProvider(
            context,
            agent,
            toolManager,
            workspaceTools,
            workspaceContext,
            providerManager,
            providerCredentials,
            mcpManager,
            reaService,
            phpService,
            checkpointStore
        );

    activeChatView = chatViewProvider;

    const chatViewRegistration =
        vscode.window.registerWebviewViewProvider(
            "localsatur.chatView",
            chatViewProvider,
            {
                webviewOptions: {
                    retainContextWhenHidden:
                        true
                }
            }
        );

    context.subscriptions.push(
        chatViewRegistration
    );

    /*
     * Attach the permission controller to the tool layer so Agent mode
     * enforces the selected permission policy (PRD Scope B/C).
     */
    toolManager.setPermissionController(
        chatViewProvider.permissionController
    );

    /*
     * A proposal the permission policy applied automatically must be
     * recorded exactly like a user-approved one: session changed
     * files, checkpoint evidence and the status line all stay real.
     */
    toolManager.setProposalAppliedListener(
        proposal =>
            chatViewProvider.handleAutoAppliedProposal(
                proposal
            )
    );

    // =========================================================
    // DIFF PROVIDER
    // =========================================================

    const diffProvider =
        new LocalSaturDiffProvider(
            toolManager
        );

    const diffProviderRegistration =
        vscode.workspace.registerTextDocumentContentProvider(
            "localsatur-preview",
            diffProvider
        );

    context.subscriptions.push(
        diffProviderRegistration
    );

    // =========================================================
    // EMPTY DIFF PROVIDER
    // =========================================================
    //
    // Used when LocalSatur AI proposes creating a new file.
    //

    const emptyDiffProvider =
        vscode.workspace.registerTextDocumentContentProvider(
            "localsatur-preview-empty",
            {
                provideTextDocumentContent(): string {
                    return "";
                }
            }
        );

    context.subscriptions.push(
        emptyDiffProvider
    );

    // =========================================================
    // HELLO WORLD
    // =========================================================

    const helloWorld =
        vscode.commands.registerCommand(
            "localsatur.helloWorld",
            () => {
                vscode.window.showInformationMessage(
                    "LocalSatur AI is running."
                );
            }
        );

    context.subscriptions.push(
        helloWorld
    );

    // =========================================================
    // TEST OLLAMA
    // =========================================================

    const testOllama =
        vscode.commands.registerCommand(
            "localsatur.testOllama",
            async () => {
                try {
                    const available =
                        await ollama.isAvailable();

                    if (!available) {
                        vscode.window.showErrorMessage(
                            "LocalSatur AI: Ollama is not available at http://localhost:11434."
                        );

                        return;
                    }

                    const models =
                        await ollama.getModels();

                    if (
                        models.length ===
                        0
                    ) {
                        vscode.window.showWarningMessage(
                            "LocalSatur AI: Ollama is running, but no models are installed."
                        );

                        return;
                    }

                    const modelNames =
                        models
                            .map(
                                model =>
                                    model.name
                            )
                            .join(", ");

                    vscode.window.showInformationMessage(
                        `LocalSatur AI: Ollama is available. Models: ${modelNames}`
                    );
                } catch (error) {
                    const message =
                        error instanceof Error
                            ? error.message
                            : String(error);

                    vscode.window.showErrorMessage(
                        `LocalSatur AI Ollama test failed: ${message}`
                    );
                }
            }
        );

    context.subscriptions.push(
        testOllama
    );

    // =========================================================
    // SET PROVIDER API KEY
    // =========================================================

    const setProviderApiKey =
        vscode.commands.registerCommand(
            "localsatur.setProviderApiKey",
            async () => {
                /*
                 * Credential configuration lives in the chat view's
                 * Provider Credentials panel. The command keeps its id
                 * for existing keybindings and opens that panel instead
                 * of duplicating a second configuration flow.
                 */
                if (
                    chatViewProvider.openProviderDirectory()
                ) {
                    try {
                        await vscode.commands.executeCommand(
                            "localsatur.chatView.focus"
                        );
                    } catch {
                        // The view host may not be ready yet; the
                        // panel still opens on its next render.
                    }

                    return;
                }

                vscode.window.showInformationMessage(
                    "LocalSatur AI: open the LocalSatur AI view and use the API Key button to configure provider credentials."
                );
            }
        );

    context.subscriptions.push(
        setProviderApiKey
    );

    // =========================================================
    // INSPECT WORKSPACE
    // =========================================================

    const inspectWorkspace =
        vscode.commands.registerCommand(
            "localsatur.inspectWorkspace",
            async () => {
                try {
                    const result =
                        await toolManager.execute(
                            "analyze_project",
                            {}
                        );

                    const document =
                        await vscode.workspace
                            .openTextDocument({
                                content:
                                    result,
                                language:
                                    "json"
                            });

                    await vscode.window
                        .showTextDocument(
                            document,
                            {
                                preview:
                                    false
                            }
                        );
                } catch (error) {
                    const message =
                        error instanceof Error
                            ? error.message
                            : String(error);

                    vscode.window.showErrorMessage(
                        `LocalSatur AI workspace inspection failed: ${message}`
                    );
                }
            }
        );

    context.subscriptions.push(
        inspectWorkspace
    );

    // =========================================================
    // DEBUG EDITOR
    // =========================================================

    const debugEditor =
        vscode.commands.registerCommand(
            "localsatur.debugEditor",
            () => {
                // IMPORTANT:
                // Do not rely only on vscode.window.activeTextEditor.
                // The LocalSatur AI Webview can have focus while a source
                // editor remains visible. VSCodeContextTools contains
                // the fallback logic for that situation.
                const editorContext =
                    vscodeContext.getActiveEditor();

                console.log(
                    "LocalSatur AI DEBUG: editor context",
                    editorContext
                );

                if (!editorContext.hasEditor) {
                    const activeEditor =
                        vscode.window.activeTextEditor;

                    const visibleEditors =
                        vscode.window.visibleTextEditors;

                    const openDocuments =
                        vscode.workspace.textDocuments;

                    const activeGroup =
                        vscode.window.tabGroups.activeTabGroup;

                    const allGroups =
                        vscode.window.tabGroups.all;

                    const diagnostic = [
                        "LocalSatur AI editor diagnostic:",
                        "",
                        "No editor was resolved.",
                        "",
                        `activeTextEditor: ${
                            activeEditor
                                ? "available"
                                : "undefined"
                        }`,
                        `visibleTextEditors: ${
                            visibleEditors.length
                        }`,
                        `workspace.textDocuments: ${
                            openDocuments.length
                        }`,
                        `activeGroup.tabs: ${
                            activeGroup.tabs.length
                        }`,
                        `tabGroups: ${
                            allGroups.length
                        }`,
                        `workspaceRoot: ${
                            workspaceRoot() ?? "none"
                        }`,
                        "",
                        "Visible editors:",
                        ...visibleEditors.map(
                            (editor, index) => {
                                const document =
                                    editor.document;

                                return [
                                    `  [${index}]`,
                                    `uri: ${document.uri.toString()}`,
                                    `scheme: ${document.uri.scheme}`,
                                    `language: ${document.languageId}`,
                                    `untitled: ${document.isUntitled}`
                                ].join(" | ");
                            }
                        ),
                        "",
                        "Open workspace documents:",
                        ...openDocuments
                            .filter(document =>
                                document.uri.scheme ===
                                    "file" &&
                                document.uri.fsPath.startsWith(
                                    workspaceRoot() ?? "\u0000"
                                )
                            )
                            .map(document =>
                                `  ${document.uri.fsPath}`
                            )
                    ].join("\n");

                    console.log(diagnostic);

                    vscode.window.showWarningMessage(
                        diagnostic,
                        {
                            modal: true
                        }
                    );

                    return;
                }

                const selection =
                    editorContext.selection;

                const diagnostic = [
                    "LocalSatur AI editor diagnostic:",
                    "",
                    `File: ${
                        editorContext.path ?? "N/A"
                    }`,
                    `Absolute path: ${
                        editorContext.absolutePath ?? "N/A"
                    }`,
                    `Language: ${
                        editorContext.languageId ?? "N/A"
                    }`,
                    `Lines: ${
                        editorContext.lineCount ?? "N/A"
                    }`,
                    `Dirty: ${
                        editorContext.isDirty ?? false
                    }`,
                    `Untitled: ${
                        editorContext.isUntitled ?? false
                    }`,
                    selection
                        ? `Selection: ${
                              selection.startLine
                          }:${selection.startCharacter} -> ${
                              selection.endLine
                          }:${selection.endCharacter}`
                        : "Selection: N/A",
                    selection
                        ? `Selected text length: ${
                              selection.text.length
                          }`
                        : "Selected text length: 0"
                ].join("\n");

                console.log(diagnostic);

                vscode.window.showInformationMessage(
                    diagnostic,
                    {
                        modal: true
                    }
                );
            }
        );

    context.subscriptions.push(
        debugEditor
    );

    // =========================================================
    // OPEN CHAT
    // =========================================================

    const openChat =
        vscode.commands.registerCommand(
            "localsatur.openChat",
            async () => {
                try {
                    /*
                     * LocalSatur AI is now hosted in the Secondary Side Bar.
                     *
                     * The previous implementation used:
                     *
                     *   workbench.action.focusView
                     *
                     * with the Webview View id. That command is not
                     * available for this purpose in the current VS Code
                     * workbench, which caused the runtime error:
                     *
                     *   command 'workbench.action.focusView' not found
                     *
                     * Focus the Secondary Side Bar instead. VS Code will
                     * keep the currently active view there, which is the
                     * LocalSatur AI view when the LocalSatur AI container is open.
                     */
                    await vscode.commands.executeCommand(
                        "workbench.action.focusAuxiliaryBar"
                    );
                } catch (error) {
                    const message =
                        error instanceof Error
                            ? error.message
                            : String(error);

                    vscode.window.showErrorMessage(
                        `LocalSatur AI could not open the chat view: ${message}`
                    );
                }
            }
        );

    context.subscriptions.push(
        openChat
    );

    // =========================================================
    // APPLY EDIT COMMAND
    // =========================================================

    const applyEdit =
        vscode.commands.registerCommand(
            "localsatur.applyEdit",
            async (
                proposalId?: string
            ) => {
                if (
                    typeof proposalId !==
                    "string"
                ) {
                    vscode.window.showErrorMessage(
                        "LocalSatur AI: No edit proposal was supplied."
                    );

                    return;
                }

                const proposal =
                    toolManager.getProposal(
                        proposalId
                    );

                if (!proposal) {
                    vscode.window.showErrorMessage(
                        "LocalSatur AI: Edit proposal not found or expired."
                    );

                    return;
                }

                try {
                    const confirmation =
                        await vscode.window.showWarningMessage(
                            `Apply LocalSatur AI edit to ${proposal.path}?`,
                            {
                                modal: true
                            },
                            "Apply Edit"
                        );

                    if (
                        confirmation !==
                        "Apply Edit"
                    ) {
                        return;
                    }

                    await toolManager.applyProposal(
                        proposalId
                    );

                    const absolutePath =
                        await workspaceTools.getAbsolutePath(
                            proposal.path
                        );

                    const document =
                        await vscode.workspace.openTextDocument(
                            vscode.Uri.file(
                                absolutePath
                            )
                        );

                    await vscode.window.showTextDocument(
                        document,
                        {
                            preview:
                                false
                        }
                    );

                    vscode.window.showInformationMessage(
                        `LocalSatur AI applied the edit to ${proposal.path}.`
                    );
                } catch (error) {
                    const message =
                        error instanceof Error
                            ? error.message
                            : String(error);

                    vscode.window.showErrorMessage(
                        `LocalSatur AI could not apply the edit: ${message}`
                    );
                }
            }
        );

    context.subscriptions.push(
        applyEdit
    );

    // =========================================================
    // REJECT EDIT COMMAND
    // =========================================================

    const rejectEdit =
        vscode.commands.registerCommand(
            "localsatur.rejectEdit",
            (
                proposalId?: string
            ) => {
                if (
                    typeof proposalId !==
                    "string"
                ) {
                    vscode.window.showErrorMessage(
                        "LocalSatur AI: No edit proposal was supplied."
                    );

                    return;
                }

                const proposal =
                    toolManager.getProposal(
                        proposalId
                    );

                if (!proposal) {
                    vscode.window.showWarningMessage(
                        "LocalSatur AI: Edit proposal not found or already removed."
                    );

                    return;
                }

                toolManager.removeProposal(
                    proposalId
                );

                vscode.window.showInformationMessage(
                    `LocalSatur AI rejected the edit proposal for ${proposal.path}.`
                );
            }
        );

    context.subscriptions.push(
        rejectEdit
    );

    // =========================================================
    // DISPOSE
    // =========================================================

    context.subscriptions.push({
        dispose: () => {
            toolManager.dispose();
        }
    });

    // =========================================================
    // ACTIVATION LOG
    // =========================================================

    console.log(
        `LocalSatur AI activated. Workspace root: ${
            workspaceRoot() ?? "none"
        }`
    );
}

// =============================================================
// DEACTIVATE
// =============================================================

export function deactivate(): void {
    activeChatView?.dispose();
    activeChatView = undefined;

    activeReaService?.dispose();
    activeReaService = undefined;

    activePhpService?.dispose();
    activePhpService = undefined;

    console.log(
        "LocalSatur AI deactivated."
    );
}

// =============================================================
// CHAT VIEW
// =============================================================

/**
 * The single, explicit execution state for the active agent run.
 *
 * Cancellation, pause and the owning panel are always created and
 * released together, so the Stop/Pause buttons and panel disposal can
 * never leave one of them behind and wedge the next request.
 */
interface ActiveRun {
    readonly cancel: vscode.CancellationTokenSource;
    readonly pause: vscode.CancellationTokenSource;
    readonly panel: vscode.WebviewView;
    readonly turnId: string;
    readonly assistantMessageId?: string;
    lastExecutionStatus?: ExecutionStatus;
}

interface TurnScope {
    turnId: string;
    messageId?: string;
}

class LocalSaturChatViewProvider
    implements vscode.WebviewViewProvider {

    private readonly context: vscode.ExtensionContext;

    private readonly agent: AgentEngine;

    private readonly toolManager: ToolManager;

    private readonly workspaceTools: WorkspaceTools;

    private readonly workspaceContext: WorkspaceContext;

    private readonly providerManager: AIProviderManager;

    private readonly providerCredentials: ProviderCredentialsService;

    private readonly mcpManager?: McpManager;

    private readonly reaService?: ReaIntegrationService;

    private readonly phpService?: PhpIntegrationService;

    private readonly checkpointStore: ExecutionCheckpointStore;

    /**
     * Provider-aware capability detector for the selected model. Shared
     * by every chat panel so cache entries and in-flight requests are
     * reused across model changes.
     */
    private readonly capabilityService: ModelCapabilityService;

    /** Most recent structured execution status for this panel. */
    private lastExecutionStatus?: ExecutionStatus;

    /** Most recent structured live activity snapshot for this panel. */
    private lastLiveSnapshot?: LiveActivitySnapshot;

    /** Persistent monitor for active and completed commands. */
    private readonly backgroundMonitor = new BackgroundCommandMonitor();

    /** All persisted sessions, oldest update first (PRD FR-012). */
    private sessions: ChatSessionSnapshot[];

    private activeSessionId: string;

    /**
     * The currently running request, or undefined when the chat is
     * idle. A WebviewView can be disposed while the agent is still
     * working (the user closes the chat, reloads the window, or moves
     * the view), and a disposed webview can never show the result or
     * answer a permission card. Binding the run to its panel lets
     * disposal cancel it instead of leaving the queue stuck forever
     * and blocking every later request.
     */
    private activeRun?: ActiveRun;

    private mcpConfigListener?: vscode.Disposable;

    private providerConfigListener?: vscode.Disposable;

    private reaStatusListener?: vscode.Disposable;

    private reaStatusBar?: vscode.StatusBarItem;

    private phpStatusListener?: vscode.Disposable;

    private phpStatusBar?: vscode.StatusBarItem;

    private workspaceListener?: vscode.Disposable;

    private activePanel?: vscode.WebviewView;

    /**
     * Permission controller for Agent mode (PRD Scope B/C). Enforced
     * entirely in the extension host; the webview only relays
     * decisions for requests this controller created.
     */
    private readonly permissions: PermissionController;

    private readonly auditLogPath: string;

    private permissionConfigListener?: vscode.Disposable;

    constructor(
        context: vscode.ExtensionContext,
        agent: AgentEngine,
        toolManager: ToolManager,
        workspaceTools: WorkspaceTools,
        workspaceContext: WorkspaceContext,
        providerManager: AIProviderManager,
        providerCredentials: ProviderCredentialsService,
        mcpManager?: McpManager,
        reaService?: ReaIntegrationService,
        phpService?: PhpIntegrationService,
        checkpointStore?: ExecutionCheckpointStore,
        capabilityService?: ModelCapabilityService
    ) {
        this.context = context;
        this.agent = agent;
        this.toolManager = toolManager;
        this.workspaceTools = workspaceTools;
        this.workspaceContext = workspaceContext;
        this.providerManager = providerManager;
        this.providerCredentials = providerCredentials;
        this.mcpManager = mcpManager;
        this.reaService = reaService;
        this.phpService = phpService;
        this.checkpointStore =
            checkpointStore ??
            new ExecutionCheckpointStore(
                context.workspaceState
            );
        this.capabilityService =
            capabilityService ??
            new ModelCapabilityService();

        /*
         * Load sessions (PRD FR-012). A workspace last used with an
         * older single-conversation layout is migrated into one
         * session so no history is lost.
         */
        const savedSessions = sanitizeSessions(
            context.workspaceState.get<unknown>(
                SESSIONS_STATE_KEY,
                []
            )
        );

        if (savedSessions.length > 0) {
            this.sessions = savedSessions;
        } else {
            const legacyMessages =
                context.workspaceState.get<unknown>(
                    CONVERSATION_STATE_KEY,
                    []
                );

            const legacyChangedFiles =
                context.workspaceState.get<unknown>(
                    CHANGED_FILES_STATE_KEY,
                    []
                );

            const legacyTimestamp = Date.now();
            const messages = Array.isArray(legacyMessages)
                ? legacyMessages
                      .map((message, index) =>
                          normalizeChatMessage(
                              message,
                              "legacy",
                              index,
                              legacyTimestamp
                          )
                      )
                      .filter(
                          (message): message is ChatMessageTurn =>
                              message !== undefined
                      )
                : [];

            const changedFiles = Array.isArray(legacyChangedFiles)
                ? legacyChangedFiles.filter(isChangedFileEntry)
                : [];

            const firstUserMessage = messages.find(
                message => message.role === "user"
            );

            const migrated: ChatSessionSnapshot = {
                id: randomUUID(),
                title: firstUserMessage
                    ? sessionTitleFromMessage(firstUserMessage.content)
                    : "New session",
                createdAt: Date.now(),
                updatedAt: Date.now(),
                messages: messages.slice(-MAX_SESSION_MESSAGES),
                changedFiles
            };

            this.sessions = [migrated];

            void this.context.workspaceState.update(
                SESSIONS_STATE_KEY,
                this.sessions
            );
        }

        const savedActiveSessionId =
            context.workspaceState.get<string>(
                ACTIVE_SESSION_STATE_KEY,
                ""
            );

        this.activeSessionId =
            savedActiveSessionId &&
            this.sessions.some(session => session.id === savedActiveSessionId)
                ? savedActiveSessionId
                : this.sessions[this.sessions.length - 1].id;

        this.auditLogPath = vscode.Uri.joinPath(
            context.globalStorageUri,
            "audit",
            "permissions.jsonl"
        ).fsPath;

        this.permissions = this.createPermissionController();
    }

    /**
     * Build the permission controller with the webview approval
     * bridge, a native modal fallback, the audit file sink and the
     * active session id for audit records (PRD 4.x, 5.x).
     */
    private createPermissionController(): PermissionController {
        const config = vscode.workspace.getConfiguration(
            "localsatur.agent"
        );

        const mode = this.parsePermissionMode(
            config.get<string>("permissionMode")
        );

        const sandbox = config.get<boolean>(
            "terminalSandbox",
            false
        );

        return new PermissionController({
            defaultMode: mode,
            sandbox,
            sessionIdProvider: () => this.activeSessionId,
            approver: request => {
                if (!this.activePanel) {
                    // No webview to show a card: fall back to the
                    // native modal so the pending request resolves.
                    void this.nativeApproval(
                        request
                    ).then(decision => {
                        this.permissions.resolve(
                            request.id,
                            decision
                        );
                    });

                    return;
                }

                this.postToWebview(this.activePanel, {
                    type: "approvalRequest",
                    request
                });
            },
            fallbackApprover: request =>
                this.nativeApproval(request),
            auditSink: record => {
                void this.appendAudit(record);
            }
        });
    }

    private parsePermissionMode(
        value: string | undefined
    ): PermissionMode {
        return value === "assisted" ||
            value === "allow-all"
            ? value
            : "manual";
    }

    private async appendAudit(
        record: unknown
    ): Promise<void> {
        try {
            const directory = path.dirname(
                this.auditLogPath
            );

            await mkdir(directory, {
                recursive: true
            });

            await appendFile(
                this.auditLogPath,
                JSON.stringify(record) + "\n",
                "utf8"
            );
        } catch (error) {
            console.warn(
                "LocalSatur AI: permission audit write failed:",
                error instanceof Error
                    ? error.message
                    : String(error)
            );
        }
    }

    private async nativeApproval(
        request: ApprovalRequest
    ): Promise<"approved" | "rejected"> {
        const detail = [
            `Operation: ${request.operation}`,
            `Tool: ${request.tool}`,
            `Resource: ${request.resource}`,
            `Risk: ${request.risk}`,
            request.detail ? `Details: ${request.detail}` : ""
        ]
            .filter(Boolean)
            .join("\n");

        const answer =
            await vscode.window.showWarningMessage(
                `Allow LocalSatur AI to run this operation?`,
                { modal: true, detail },
                "Approve"
            );

        return answer === "Approve"
            ? "approved"
            : "rejected";
    }

    private postPermissionState(
        panel?: vscode.WebviewView
    ): void {
        panel?.webview.postMessage({
            type: "permissionState",
            ...this.permissions.getState()
        });
    }

    /**
     * Push resumable-checkpoint state and the execution policy to the
     * composer. The webview only needs a compact summary.
     */
    private async recordAppliedProposalProgress(
        proposalId: string
    ): Promise<void> {
        try {
            await recordAppliedProposalInCheckpoint(
                this.checkpointStore,
                proposalId
            );
        } catch {
            // The workspace apply has already succeeded. A checkpoint
            // persistence failure must not report the file operation as failed.
        }
    }

    /**
     * Bookkeeping for a proposal applied automatically by the
     * permission policy. The workspace write already succeeded, so
     * this only reconciles tracking and UI state.
     */
    async handleAutoAppliedProposal(
        proposal: FileEditProposal
    ): Promise<void> {
        await this.recordAppliedProposalProgress(
            proposal.id
        );

        try {
            if (
                proposal.operation === "write" ||
                proposal.operation === "replace" ||
                proposal.operation === "delete" ||
                proposal.operation === "rename"
            ) {
                const recordedOperation =
                    proposal.operation === "write" ||
                    proposal.operation === "replace"
                        ? "edit"
                        : proposal.operation;

                const activeSession =
                    this.ensureActiveSession();

                activeSession.changedFiles =
                    recordChangedFile(
                        activeSession.changedFiles,
                        {
                            path: proposal.path,
                            targetPath:
                                proposal.operation ===
                                "rename"
                                    ? proposal.targetPath
                                    : undefined,
                            operation:
                                recordedOperation,
                            timestamp: Date.now()
                        }
                    );

                activeSession.updatedAt = Date.now();

                await this.persistSessions();

                const panel = this.activePanel;

                if (panel) {
                    panel.webview.postMessage({
                        type: "changedFiles",
                        changedFiles:
                            activeSession.changedFiles
                    });
                    this.postSessionState(panel);
                }
            }
        } catch {
            // Tracking is best-effort; the applied edit is real.
        }

        const panel = this.activePanel;

        if (panel) {
            panel.webview.postMessage({
                type: "editApplied",
                proposalId: proposal.id
            });
        }
    }

    private postExecutionState(
        panel?: vscode.WebviewView
    ): void {
        if (!panel) {
            return;
        }

        const checkpoint =
            this.checkpointStore.latestResumable();

        const settings =
            readExecutionSettings("agent");

        this.postToWebview(panel, {
            type: "executionState",
            running: this.activeRun !== undefined,
            execution:
                this.activeRun
                    ?.lastExecutionStatus ??
                this.lastExecutionStatus,
            checkpoint: checkpoint
                ? summarizeCheckpoint(checkpoint)
                : undefined,
            autoContinuation:
                settings.autoContinuation,
            maxIterations:
                settings.maxIterations,
            unlimitedIterations:
                settings.maxIterations === 0,
            tokenBudget: settings.tokenBudget,
            costBudgetUsd:
                settings.costBudgetUsd,
            maxConsecutiveNoProgress:
                settings.maxConsecutiveNoProgress,
            maxContinuationRounds:
                settings.maxContinuationRounds,
            maxExecutionMinutes:
                settings.maxExecutionMinutes
        });
    }

    /**
     * Bound an async operation with a hard wall-clock deadline. If the
     * operation does not settle in time, the original promise is left
     * to resolve on its own (never left dangling on the event loop's
     * critical path) and a clear Error is rejected instead.
     */
    private withTimeout<T>(
        promise: Promise<T>,
        timeoutMs: number,
        message: string
    ): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            const timer = setTimeout(() => {
                reject(new Error(message));
            }, timeoutMs);

            promise.then(
                value => {
                    clearTimeout(timer);
                    resolve(value);
                },
                error => {
                    clearTimeout(timer);
                    reject(error);
                }
            );
        });
    }

    /**
     * Convert one engine activity event into a user-facing update and
     * push it to the chat view. This is the live activity feed that
     * shows tool calls, file operations, warnings and progress in the
     * timeline while the run is active. Internal bookkeeping events
     * (counters, compaction, checkpoint persistence) are filtered out
     * by `translateActivity` and never reach the webview.
     */
    private postActivity(
        panel: vscode.WebviewView,
        activity: AgentActivity,
        scope?: TurnScope
    ): void {
        // Forward granular waiting states directly as status messages so
        // the webview can show distinct provider activity states
        // (Connecting to provider, Waiting for first token, Receiving
        // response, etc.) without being filtered by translateActivity.
        if (activity.type === "status") {
            this.postToWebview(panel, {
                type: "status",
                status: activity.label,
                detail: activity.detail,
                ...(scope?.turnId ? { turnId: scope.turnId } : {}),
                ...(scope?.messageId ? { messageId: scope.messageId } : {})
            });
            return;
        }

        // Structured tool activity is delivered through activityEvent so
        // the webview can render it inline. Do not duplicate it as a
        // separate progress/task-card update.
        if (activity.type === "tool") {
            return;
        }

        const update = translateActivity(activity);

        if (update) {
            this.postToWebview(panel, {
                type: "progressUpdate",
                update,
                ...(scope?.turnId ? { turnId: scope.turnId } : {}),
                ...(scope?.messageId ? { messageId: scope.messageId } : {})
            });
        }
    }

    /**
     * Push the live task snapshot (files inspected/modified, completed
     * and pending subtasks, errors, last successful operation) to the
     * chat view. The snapshot fields are already user-meaningful facts.
     */
    private postProgress(
        panel: vscode.WebviewView,
        snapshot: TaskProgressSnapshot,
        scope?: TurnScope
    ): void {
        this.postToWebview(panel, {
            type: "progress",
            snapshot,
            ...(scope?.turnId ? { turnId: scope.turnId } : {}),
            ...(scope?.messageId ? { messageId: scope.messageId } : {})
        });
    }

    private postActivityEvent(
        panel: vscode.WebviewView,
        event: AgentActivityEvent,
        scope?: TurnScope
    ): void {
        this.postToWebview(panel, {
            type: "activityEvent",
            event,
            ...(scope?.turnId ? { turnId: scope.turnId } : {}),
            ...(scope?.messageId ? { messageId: scope.messageId } : {})
        });
    }

    private postLiveSnapshot(
        panel: vscode.WebviewView,
        snapshot: LiveActivitySnapshot,
        scope?: TurnScope
    ): void {
        this.lastLiveSnapshot = snapshot;
        this.postToWebview(panel, {
            type: "liveActivitySnapshot",
            snapshot,
            ...(scope?.turnId ? { turnId: scope.turnId } : {}),
            ...(scope?.messageId ? { messageId: scope.messageId } : {})
        });
    }

    get permissionController(): PermissionController {
        return this.permissions;
    }

    /**
     * Stop any running request and release its execution state so
     * extension deactivation (or a full teardown) never leaves the
     * chat queue wedged behind a run whose panel is already gone.
     * Pending approval cards are rejected so tool calls waiting on
     * them unwind instead of hanging.
     */
    dispose(): void {
        /*
         * Reject any outstanding approvals first, unconditionally, so
         * a tool call waiting on one unwinds even if the run handle was
         * already cleared. Idempotent: cancelPending() on an empty
         * registry is a no-op.
         */
        this.permissions.cancelPending();
        this.backgroundMonitor.cancelAll();

        const run = this.activeRun;

        if (run) {
            run.cancel.cancel();
            run.pause.cancel();
            this.activeRun = undefined;
        }
    }

    /**
     * Command-palette and view-toolbar implementation of New Conversation.
     * Keep this in the production provider rather than a separate chat
     * entrypoint so command behavior and session persistence stay unified.
     */
    async newConversation(): Promise<void> {
        if (this.activeRun) {
            this.permissions.cancelPending();
            this.backgroundMonitor.cancelAll();
            this.activeRun.cancel.cancel();
            this.activeRun.pause.cancel();
            this.activeRun = undefined;
        }

        this.createSession();

        if (this.activePanel) {
            this.postToWebview(this.activePanel, {
                type: "conversationCleared",
                changedFiles: []
            });
            this.postSessionState(this.activePanel);
        }

        await this.persistSessions();
    }

    stopGeneration(): void {
        if (!this.activeRun) {
            return;
        }

        this.permissions.cancelPending();
        this.backgroundMonitor.cancelAll();
        this.activeRun.cancel.cancel();
        this.postToWebview(this.activeRun.panel, {
            type: "status",
            status: "Canceling..."
        });
    }

    sendChatText(text: string): void {
        if (!this.activePanel) {
            return;
        }

        this.postToWebview(this.activePanel, {
            type: "executeChat",
            text
        });
    }

    /**
     * Resume a persisted checkpoint without restarting the task. The
     * engine receives the checkpoint explicitly; the session transcript
     * stays the same and the UI is updated exactly like a normal run.
     */
    private async resumeFromCheckpoint(
        panel: vscode.WebviewView,
        checkpoint: ExecutionCheckpoint
    ): Promise<void> {
        const requestCancellation =
            new vscode.CancellationTokenSource();
        const pauseRequest =
            new vscode.CancellationTokenSource();

        const turnId = randomUUID();
        const assistantMessageId = randomUUID();
        const scope: TurnScope = {
            turnId,
            messageId: assistantMessageId
        };
        this.activeRun = {
            cancel: requestCancellation,
            pause: pauseRequest,
            panel,
            turnId,
            assistantMessageId
        };

        /*
         * Restore the checkpoint's conversation when it still exists, so
         * a restart cannot resume the task into an unrelated session.
         */
        const checkpointSession = checkpoint.sessionId
            ? this.sessions.find(
                  session =>
                      session.id === checkpoint.sessionId
              )
            : undefined;

        if (checkpointSession) {
            this.switchToSession(checkpointSession.id);
            this.postSessionState(panel);
        }

        const runSession =
            checkpointSession ??
            this.ensureActiveSession();
        const runSessionId = runSession.id;

        /*
         * A checkpoint records the permission policy it was created
         * under. Restore it before the run so a resumed task keeps the
         * same approval behaviour instead of silently adopting a
         * stale webview/default mode.
         */
        if (checkpoint.permissionMode) {
            this.permissions.setMode(
                checkpoint.permissionMode
            );
            this.postPermissionState(panel);
        }

        this.postToWebview(panel, {
            type: "turnStart",
            turnId,
            messageId: assistantMessageId,
            assistantMessageId,
            timestamp: Date.now(),
            resume: true
        });

        this.postToWebview(panel, {
            type: "status",
            status: "Resuming checkpoint",
            turnId,
            messageId: assistantMessageId
        });

        try {
            const result = await this.agent.run(
                checkpoint.originalRequest,
                async chunk => {
                    if (!chunk) {
                        return;
                    }

                    this.postToWebview(panel, {
                        type: "stream",
                        content: chunk,
                        messageId: assistantMessageId,
                        turnId,
                        timestamp: Date.now()
                    });
                },
                checkpoint.mode,
                turnsToChatMessages(runSession.messages),
                {
                    cancellationToken:
                        requestCancellation.token,
                    pauseToken: pauseRequest.token,
                    sessionId: runSessionId,
                    messageId: assistantMessageId,
                    permissionMode:
                        checkpoint.permissionMode ??
                        this.permissions.getMode(),
                    resumeCheckpoint: checkpoint,
                    backgroundMonitor: this.backgroundMonitor,
                    onActivity: async activity => {
                        // Live activity feed: tool calls, file
                        // operations, warnings and progress reach the
                        // chat timeline as translated user updates.
                        this.postActivity(panel, activity, scope);
                    },
                    onActivityEvent: (event, snapshot) => {
                        this.postActivityEvent(panel, event, scope);
                        this.postLiveSnapshot(panel, snapshot, scope);
                    },
                    onLiveSnapshot: snapshot => {
                        this.postLiveSnapshot(panel, snapshot, scope);
                    },
                    onStreamReset: () => {
                        this.postToWebview(panel, {
                            type: "streamReset",
                            messageId: assistantMessageId,
                            turnId
                        });
                    },
                    onProgress: snapshot => {
                        this.postProgress(panel, snapshot, scope);
                    },
                    onCheckpoint: () => {
                        this.postExecutionState(panel);
                    },
                    onExecutionStatus: status => {
                        this.lastExecutionStatus = status;
                        if (this.activeRun) {
                            this.activeRun.lastExecutionStatus =
                                status;
                        }
                        this.postExecutionState(panel);
                    }
                }
            );

            const activeSession =
                this.sessions.find(
                    session =>
                        session.id === runSessionId
                ) ?? runSession;

            activeSession.messages.push(
                {
                    id: randomUUID(),
                    turnId,
                    role: "user",
                    content: `Resume checkpoint ${checkpoint.taskId} (continuation round ${checkpoint.continuationRound}).`,
                    timestamp: Date.now()
                },
                {
                    id: assistantMessageId,
                    turnId,
                    role: "assistant",
                    content: result.content.slice(0, 12000),
                    timestamp: Date.now()
                }
            );

            if (
                activeSession.messages.length >
                MAX_SESSION_MESSAGES
            ) {
                activeSession.messages.splice(
                    0,
                    activeSession.messages.length -
                        MAX_SESSION_MESSAGES
                );
            }

            activeSession.updatedAt = Date.now();

            await this.persistSessions();
            this.postSessionState(panel);

            this.postToWebview(panel, {
                type: "response",
                messageId: assistantMessageId,
                turnId,
                content: result.content,
                steps: result.steps,
                activitySnapshot: result.activitySnapshot,
                outcome: stopReasonUserLabel(
                    result.stopReason,
                    result.maxIterationsReached
                )
            });

            if (result.plan) {
                this.postToWebview(panel, {
                    type: "plan",
                    plan: result.plan,
                    messageId: assistantMessageId,
                    turnId
                });
            }

            for (const proposalId of result.proposals) {
                const proposal =
                    this.toolManager.getProposal(
                        proposalId
                    );

                if (!proposal) {
                    continue;
                }

                this.postToWebview(panel, {
                    type: "editProposal",
                    proposal: {
                        id: proposal.id,
                        path: proposal.path,
                        reason: proposal.reason,
                        operation:
                            proposal.operation ?? "write",
                        targetPath: proposal.targetPath,
                        createdAt: proposal.createdAt,
                        isNewFile:
                            proposal.isNewFile === true,
                        workspaceRoot:
                            this.workspaceTools.getWorkspaceInfo()
                                ?.root
                    }
                });
            }

            this.postToWebview(panel, {
                type: "status",
                status: stopReasonUserLabel(
                    result.stopReason,
                    result.maxIterationsReached
                ).label,
                turnId,
                messageId: assistantMessageId
            });
        } catch (error) {
            const canceled =
                requestCancellation.token
                    .isCancellationRequested ||
                error instanceof ProviderCanceledError;
            const errorMessage = friendlyChatError(error);

            if (canceled) {
                this.postToWebview(panel, {
                    type: "response",
                    messageId: assistantMessageId,
                    turnId,
                    content:
                        "Request canceled. No unapproved changes were applied."
                });
                this.postToWebview(panel, {
                    type: "status",
                    status: "Canceled",
                    turnId,
                    messageId: assistantMessageId
                });
            } else {
                this.postToWebview(panel, {
                    type: "error",
                    messageId: assistantMessageId,
                    turnId,
                    message: errorMessage,
                    recoverable: true
                });
                this.postToWebview(panel, {
                    type: "status",
                    status: "Failed",
                    turnId,
                    messageId: assistantMessageId
                });
            }
        } finally {
            if (
                this.activeRun?.cancel ===
                requestCancellation
            ) {
                this.activeRun = undefined;
            }

            requestCancellation.dispose();
            pauseRequest.dispose();

            this.postExecutionState(panel);
        }
    }

    // =========================================================
    // SESSIONS (PRD FR-012)
    // =========================================================

    private createSession(): ChatSessionSnapshot {
        const session: ChatSessionSnapshot = {
            id: randomUUID(),
            title: "New session",
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: [],
            changedFiles: []
        };

        this.sessions.push(session);

        /*
         * Drop the oldest sessions beyond the cap, never the active one.
         */
        if (this.sessions.length > MAX_SESSIONS) {
            const byOldest = [...this.sessions].sort(
                (a, b) => a.updatedAt - b.updatedAt
            );

            for (
                const candidate of byOldest
            ) {
                if (this.sessions.length <= MAX_SESSIONS) {
                    break;
                }

                if (candidate.id !== this.activeSessionId) {
                    this.sessions = this.sessions.filter(
                        session => session.id !== candidate.id
                    );
                }
            }
        }

        this.switchToSession(session.id);

        return session;
    }

    private switchToSession(sessionId: string): void {
        this.activeSessionId = sessionId;
        void this.persistSessions();
    }

    private ensureActiveSession(): ChatSessionSnapshot {
        let active = this.sessions.find(
            session => session.id === this.activeSessionId
        );

        if (!active) {
            active = this.createSession();
        }

        return active;
    }

    private async persistSessions(): Promise<void> {
        await this.context.workspaceState.update(
            SESSIONS_STATE_KEY,
            this.sessions
        );

        await this.context.workspaceState.update(
            ACTIVE_SESSION_STATE_KEY,
            this.activeSessionId
        );
    }

    private postSessionState(
        panel: vscode.WebviewPanel | vscode.WebviewView
    ): void {
        this.postToWebview(panel, {
            type: "sessions",
            sessions: summarizeSessions(
                this.sessions,
                this.activeSessionId
            ),
            activeSessionId: this.activeSessionId
        });
    }

    /**
     * Best-effort UI update.
     *
     * `webview.postMessage` rejects once the view is disposed. The
     * agent run must never fail because a chat panel went away
     * mid-stream, so lifecycle messages go through this helper and
     * ignore both synchronous throws and rejected sends.
     */
    private postToWebview(
        panel:
            | vscode.WebviewView
            | vscode.WebviewPanel
            | undefined,
        message: unknown
    ): void {
        if (!panel) {
            return;
        }

        try {
            void panel.webview
                .postMessage(message)
                .then(undefined, () => undefined);
        } catch {
            // The view was disposed between the check and the call.
        }
    }

    private postMcpStatus(
        panel: vscode.WebviewPanel | vscode.WebviewView,
        statuses: McpServerStatus[]
    ): void {
        panel.webview.postMessage({
            type: "mcpStatus",
            statuses
        });
    }

    /**
     * Push the registered provider list to the active-provider
     * selector. Credential changes call this so a newly configured
     * provider appears without switching the current selection.
     */
    private postProviders(
        panel: vscode.WebviewPanel | vscode.WebviewView
    ): void {
        const providers =
            this.providerManager
                .getProviders()
                .map(provider => ({
                    id: provider.id,
                    name: provider.name
                }));

        const currentProvider =
            vscode.workspace
                .getConfiguration("localsatur")
                .get<string>(
                    "provider",
                    this.providerManager
                        .getActiveProviderId() ||
                        "ollama"
                );

        panel.webview.postMessage({
            type: "providers",
            providers,
            selectedProvider: currentProvider
        });
    }

    /**
     * Push REA's real backend state to the Integrations panel. The
     * provider flag tells the UI whether the active provider can
     * consume extension-supplied tools (the OpenCode CLI cannot).
     */
    private postReaStatus(
        panel: vscode.WebviewPanel | vscode.WebviewView
    ): void {
        const provider = this.providerManager.getActiveProvider();

        panel.webview.postMessage({
            type: "reaStatus",
            status: this.reaService?.currentStatus,
            provider: provider
                ? {
                    id: provider.id,
                    name: provider.name,
                    delegated: provider.delegatedAgent === true
                }
                : undefined
        });
    }

    private updateReaStatusBar(): void {
        if (!this.reaStatusBar || !this.reaService) {
            return;
        }

        const status = this.reaService.currentStatus;

        this.reaStatusBar.text =
            `$(plug) REA: ${reaStateLabel(status.state)}`;

        this.reaStatusBar.tooltip =
            status.error ??
            (status.connected
                ? `${status.toolCount} REA tool(s) available to the Agent.`
                : status.name);

        this.reaStatusBar.command = "localsatur.openChat";

        if (status.enabled || status.state !== "disabled") {
            this.reaStatusBar.show();
        } else {
            this.reaStatusBar.hide();
        }
    }

    /**
     * Push PHP's real backend state to the Integrations panel. PHP is
     * independent from REA: its own toggle, its own tool count and its
     * own errors.
     */
    private postPhpStatus(
        panel: vscode.WebviewPanel | vscode.WebviewView
    ): void {
        const provider = this.providerManager.getActiveProvider();

        panel.webview.postMessage({
            type: "phpStatus",
            status: this.phpService?.currentStatus,
            provider: provider
                ? {
                    id: provider.id,
                    name: provider.name,
                    delegated: provider.delegatedAgent === true
                }
                : undefined
        });
    }

    private updatePhpStatusBar(): void {
        if (!this.phpStatusBar || !this.phpService) {
            return;
        }

        const status = this.phpService.currentStatus;

        this.phpStatusBar.text =
            `$(code) PHP: ${phpStateLabel(status.state)}`;

        this.phpStatusBar.tooltip =
            status.error ??
            (status.connected
                ? `${status.toolCount} PHP tool(s) available to the Agent.`
                : status.name);

        this.phpStatusBar.command = "localsatur.openChat";

        if (status.enabled || status.state !== "disabled") {
            this.phpStatusBar.show();
        } else {
            this.phpStatusBar.hide();
        }
    }

    /**
     * Push the active workspace scope to the chat UI so the header can
     * show which project is being inspected and edited.
     */
    private postWorkspaceState(
        panel: vscode.WebviewPanel | vscode.WebviewView
    ): void {
        const info = this.workspaceTools.getWorkspaceInfo();

        panel.webview.postMessage({
            type: "workspace",
            workspace: info
                ? {
                      root: info.root,
                      name:
                          this.workspaceContext.getActiveFolder()
                              ?.name ??
                          info.folders[0]?.name,
                      multiRoot: info.multiRoot,
                      folders: info.folders,
                      inspected: this.workspaceTools.getInspectedFiles()
                  }
                : {
                      root: undefined,
                      name: undefined,
                      multiRoot: false,
                      folders: [],
                      inspected: []
                  }
        });
    }

    /**
     * Open the Provider Credentials panel inside the chat view.
     * Returns false when the view has not been resolved yet, so the
     * caller can fall back to a message.
     */
    openProviderDirectory(): boolean {
        if (!this.activePanel) {
            return false;
        }

        void this.activePanel.webview.postMessage({
            type: "openProviderDirectory"
        });

        return true;
    }

    resolveWebviewView(
        webviewView: vscode.WebviewView
    ): void {
        const panel = webviewView;

        panel.webview.options = {
            enableScripts:
                true,

            localResourceRoots: [
                vscode.Uri.joinPath(
                    this.context.extensionUri,
                    "dist"
                )
            ]
        };

        const nonce = randomUUID().replace(/-/g, "");

        const markdownScriptUri = panel.webview.asWebviewUri(
            vscode.Uri.joinPath(
                this.context.extensionUri,
                "dist",
                "webview-markdown.js"
            )
        ).toString();

        panel.webview.html =
            getChatHtml(nonce, markdownScriptUri);

        this.activePanel = panel;

        /*
         * A WebviewView is disposed when the user closes the chat or
         * the extension host tears the view down. Nothing can display
         * a result or answer a permission card after that, so stop
         * the run bound to this view instead of leaving the Stop
         * button and the active run stuck and blocking every later
         * request.
         */
        const panelDisposal = panel.onDidDispose(() => {
            if (this.activePanel === panel) {
                this.activePanel = undefined;
            }

            if (this.activeRun?.panel === panel) {
                this.permissions.cancelPending();
                this.activeRun.cancel.cancel();
            }
        });

        this.context.subscriptions.push(panelDisposal);

        // Tell the UI which project the agent is bound to.
        this.postWorkspaceState(panel);

        // Agent permission mode + terminal sandbox state (PRD Scope B).
        this.postPermissionState(panel);

        // Resumable execution checkpoint and continuation policy.
        this.postExecutionState(panel);

        // Real REA state, restored from persisted configuration.
        this.postReaStatus(panel);

        // Real PHP state, independent from REA.
        this.postPhpStatus(panel);

        if (!this.reaStatusBar && this.reaService) {
            this.reaStatusBar =
                vscode.window.createStatusBarItem(
                    vscode.StatusBarAlignment.Right,
                    100
                );

            this.reaStatusBar.name = "LocalSatur AI REA";

            this.context.subscriptions.push(
                this.reaStatusBar
            );

            this.updateReaStatusBar();
        }

        if (!this.reaStatusListener && this.reaService) {
            this.reaStatusListener =
                this.reaService.onDidChangeStatus(status => {
                    const currentPanel = this.activePanel;

                    if (currentPanel) {
                        this.postReaStatus(currentPanel);
                    }

                    this.updateReaStatusBar();

                    if (status.state === "error" && status.error) {
                        console.warn(
                            `LocalSatur AI REA: ${status.error}`
                        );
                    }
                });

            this.context.subscriptions.push(
                this.reaStatusListener
            );
        }

        if (!this.phpStatusBar && this.phpService) {
            this.phpStatusBar =
                vscode.window.createStatusBarItem(
                    vscode.StatusBarAlignment.Right,
                    99
                );

            this.phpStatusBar.name = "LocalSatur AI PHP";

            this.context.subscriptions.push(
                this.phpStatusBar
            );

            this.updatePhpStatusBar();
        }

        if (!this.phpStatusListener && this.phpService) {
            this.phpStatusListener =
                this.phpService.onDidChangeStatus(status => {
                    const currentPanel = this.activePanel;

                    if (currentPanel) {
                        this.postPhpStatus(currentPanel);
                    }

                    this.updatePhpStatusBar();

                    if (status.state === "error" && status.error) {
                        console.warn(
                            `LocalSatur AI PHP: ${status.error}`
                        );
                    }
                });

            this.context.subscriptions.push(
                this.phpStatusListener
            );
        }

        if (!this.workspaceListener) {
            this.workspaceListener =
                this.workspaceContext.onDidChange(() => {
                    const currentPanel = this.activePanel;

                    if (currentPanel) {
                        this.postWorkspaceState(currentPanel);
                    }
                });

            this.context.subscriptions.push(
                this.workspaceListener
            );
        }

        // Surface real MCP server status (PRD FR-020).
        void this.mcpManager
            ?.refreshShared()
            .then(() => {
                if (this.mcpManager) {
                    this.postMcpStatus(panel, this.mcpManager.statuses);
                }
            })
            .catch(() => undefined);

        if (!this.mcpConfigListener) {
            this.mcpConfigListener =
                vscode.workspace.onDidChangeConfiguration(event => {
                    if (
                        event.affectsConfiguration("localsatur.mcp") &&
                        this.mcpManager
                    ) {
                        void this.mcpManager
                            .refresh()
                            .then(statuses => {
                                this.postMcpStatus(panel, statuses);
                            })
                            .catch(() => undefined);
                    }
                });

            this.context.subscriptions.push(
                this.mcpConfigListener
            );
        }

        if (!this.providerConfigListener) {
            this.providerConfigListener =
                vscode.workspace.onDidChangeConfiguration(event => {
                    if (
                        !event.affectsConfiguration(
                            "localsatur.provider"
                        ) &&
                        !event.affectsConfiguration(
                            "localsatur.providers"
                        ) &&
                        !event.affectsConfiguration(
                            "localsatur.customProviders"
                        ) &&
                        !event.affectsConfiguration(
                            "localsatur.ollama.host"
                        )
                    ) {
                        return;
                    }

                    /*
                     * A provider added outside the credential panel
                     * (for example a custom OpenAI-compatible endpoint
                     * saved in Settings) must become selectable
                     * without a window reload. Rebuild the registry
                     * from the new settings, then refresh the list the
                     * webview is showing.
                     */
                    this.providerManager.refreshProviders();
                    this.capabilityService.clearCache();

                    const currentPanel = this.activePanel;

                    if (currentPanel) {
                        this.postProviders(currentPanel);
                    }
                });

            this.context.subscriptions.push(
                this.providerConfigListener
            );
        }

        if (!this.permissionConfigListener) {
            this.permissionConfigListener =
                vscode.workspace.onDidChangeConfiguration(event => {
                    if (
                        !event.affectsConfiguration(
                            "localsatur.agent.permissionMode"
                        ) &&
                        !event.affectsConfiguration(
                            "localsatur.agent.terminalSandbox"
                        )
                    ) {
                        return;
                    }

                    const config = vscode.workspace.getConfiguration(
                        "localsatur.agent"
                    );

                    this.permissions.setMode(
                        this.parsePermissionMode(
                            config.get<string>(
                                "permissionMode"
                            )
                        )
                    );

                    this.permissions.setSandbox(
                        config.get<boolean>(
                            "terminalSandbox",
                            false
                        )
                    );

                    void this.toolManager
                        .applyEligiblePendingProposals();

                    this.postPermissionState(
                        this.activePanel
                    );
                });

            this.context.subscriptions.push(
                this.permissionConfigListener
            );
        }

    // =========================================================
    // WEBVIEW MESSAGES
    // =========================================================

    const messageDisposable =
        panel.webview.onDidReceiveMessage(
            async message => {
                /*
                 * A disposed view can still deliver a queued message.
                 * Ignore anything that no longer belongs to the live
                 * chat so a stale UI cannot start a second run or
                 * overwrite the current session.
                 */
                if (panel !== this.activePanel) {
                    return;
                }

                try {

                    if (message?.type === "getConversation") {
                        const active =
                            this.ensureActiveSession();

                        panel.webview.postMessage({
                            type: "conversation",
                            reset: true,
                            messages: active.messages,
                            changedFiles: active.changedFiles
                        });

                        this.postWorkspaceState(panel);
                        this.postPermissionState(panel);
                        this.postSessionState(panel);
                        this.postExecutionState(panel);
                        return;
                    }

                    if (message?.type === "getWorkspace") {
                        this.postWorkspaceState(panel);
                        return;
                    }

                    // =============================================
                    // REA INTEGRATION
                    // =============================================

                    if (message?.type === "getReaStatus") {
                        this.postReaStatus(panel);
                        return;
                    }

                    if (message?.type === "reaSetEnabled") {
                        if (!this.reaService) {
                            return;
                        }

                        try {
                            await this.reaService.setEnabled(
                                message.enabled === true
                            );
                        } catch (error) {
                            panel.webview.postMessage({
                                type: "reaError",
                                message:
                                    error instanceof Error
                                        ? error.message
                                        : String(error)
                            });
                        }

                        this.postReaStatus(panel);
                        this.postMcpStatus(
                            panel,
                            this.mcpManager?.statuses ?? []
                        );
                        return;
                    }

                    if (message?.type === "reaSetUseInChat") {
                        if (!this.reaService) {
                            return;
                        }

                        try {
                            await this.reaService.setUseInChat(
                                message.useInChat === true
                            );
                        } catch (error) {
                            panel.webview.postMessage({
                                type: "reaError",
                                message:
                                    error instanceof Error
                                        ? error.message
                                        : String(error)
                            });
                        }

                        this.postReaStatus(panel);
                        return;
                    }

                    if (message?.type === "reaSetPhpImplementation") {
                        if (!this.reaService) {
                            return;
                        }

                        try {
                            await this.reaService.setPhpImplementation(
                                message.phpImplementation === true
                            );
                        } catch (error) {
                            panel.webview.postMessage({
                                type: "reaError",
                                message:
                                    error instanceof Error
                                        ? error.message
                                        : String(error)
                            });
                        }

                        this.postReaStatus(panel);
                        return;
                    }

                    if (message?.type === "reaInstall") {
                        if (!this.reaService) {
                            return;
                        }

                        const version =
                            this.reaService.currentStatus.desiredVersion;

                        const confirmation =
                            await vscode.window.showWarningMessage(
                                `Install rea-agents v${version} into LocalSatur AI's global storage? ` +
                                "This downloads the package with npm and does not modify other applications.",
                                { modal: true },
                                "Install REA"
                            );

                        if (confirmation !== "Install REA") {
                            this.postReaStatus(panel);
                            return;
                        }

                        await this.reaService.install();

                        this.postReaStatus(panel);
                        this.postMcpStatus(
                            panel,
                            this.mcpManager?.statuses ?? []
                        );
                        return;
                    }

                    if (message?.type === "reaReconnect") {
                        if (!this.reaService) {
                            return;
                        }

                        await this.reaService.reconnect();

                        this.postReaStatus(panel);
                        this.postMcpStatus(
                            panel,
                            this.mcpManager?.statuses ?? []
                        );
                        return;
                    }

                    if (message?.type === "reaOpenDocs") {
                        await vscode.env.openExternal(
                            vscode.Uri.parse(REA_DOCS_URL)
                        );
                        return;
                    }

                    if (message?.type === "reaOpenSettings") {
                        await vscode.commands.executeCommand(
                            "workbench.action.openSettings",
                            "localsatur.rea"
                        );
                        return;
                    }

                    // =============================================
                    // PHP REVERSE ENGINEERING
                    // =============================================

                    if (message?.type === "getPhpStatus") {
                        this.postPhpStatus(panel);
                        return;
                    }

                    if (message?.type === "phpSetEnabled") {
                        if (!this.phpService) {
                            return;
                        }

                        try {
                            await this.phpService.setEnabled(
                                message.enabled === true
                            );
                        } catch (error) {
                            panel.webview.postMessage({
                                type: "phpError",
                                message:
                                    error instanceof Error
                                        ? error.message
                                        : String(error)
                            });
                        }

                        this.postPhpStatus(panel);
                        this.postMcpStatus(
                            panel,
                            this.mcpManager?.statuses ?? []
                        );
                        return;
                    }

                    if (message?.type === "phpSetUseInChat") {
                        if (!this.phpService) {
                            return;
                        }

                        try {
                            await this.phpService.setUseInChat(
                                message.useInChat === true
                            );
                        } catch (error) {
                            panel.webview.postMessage({
                                type: "phpError",
                                message:
                                    error instanceof Error
                                        ? error.message
                                        : String(error)
                            });
                        }

                        this.postPhpStatus(panel);
                        return;
                    }

                    if (message?.type === "phpRestart") {
                        if (!this.phpService) {
                            return;
                        }

                        await this.phpService.reconnect();

                        this.postPhpStatus(panel);
                        this.postMcpStatus(
                            panel,
                            this.mcpManager?.statuses ?? []
                        );
                        return;
                    }

                    if (message?.type === "phpOpenDocs") {
                        await vscode.env.openExternal(
                            vscode.Uri.parse(PHP_DOCS_URL)
                        );
                        return;
                    }

                    if (message?.type === "phpOpenSettings") {
                        await vscode.commands.executeCommand(
                            "workbench.action.openSettings",
                            "localsatur.php"
                        );
                        return;
                    }

                    if (message?.type === "openProviderSettings") {
                        await vscode.commands.executeCommand(
                            "workbench.action.openSettings",
                            "localsatur.provider"
                        );
                        return;
                    }

                    if (message?.type === "openMcpSettings") {
                        await vscode.commands.executeCommand(
                            "workbench.action.openSettings",
                            "localsatur.mcp"
                        );
                        return;
                    }

                    if (message?.type === "openPermissionsSettings") {
                        await vscode.commands.executeCommand(
                            "workbench.action.openSettings",
                            "localsatur.agent.permissionMode"
                        );
                        return;
                    }

                    if (message?.type === "setActiveFolder") {
                        const folder =
                            typeof message.folder === "string"
                                ? message.folder
                                : "";

                        if (folder) {
                            this.workspaceContext.setActiveFolder(
                                folder
                            );
                        }

                        this.postWorkspaceState(panel);
                        return;
                    }

                    /*
                     * Session changes mid-run would send the result to
                     * a session other than the one the request was
                     * started from (or delete that session). Keep the
                     * run and its history bound together.
                     */
                    if (
                        (message?.type === "newChat" ||
                            message?.type === "switchSession" ||
                            message?.type === "deleteSession") &&
                        this.activeRun
                    ) {
                        this.postToWebview(panel, {
                            type: "error",
                            message:
                                "Stop the running request before changing sessions."
                        });
                        return;
                    }

                    if (message?.type === "newChat") {
                        this.createSession();

                        panel.webview.postMessage({
                            type: "conversationCleared",
                            changedFiles: []
                        });
                        this.postSessionState(panel);
                        return;
                    }

                    if (message?.type === "switchSession") {
                        const target = this.sessions.find(
                            session => session.id === message.id
                        );

                        if (target) {
                            this.switchToSession(target.id);

                            panel.webview.postMessage({
                                type: "conversation",
                                reset: true,
                                messages: target.messages,
                                changedFiles: target.changedFiles
                            });
                            this.postSessionState(panel);
                        }

                        return;
                    }

                    if (message?.type === "deleteSession") {
                        const target = this.sessions.find(
                            session => session.id === message.id
                        );

                        if (target) {
                            this.sessions = this.sessions.filter(
                                session => session.id !== target.id
                            );

                            if (this.activeSessionId === target.id) {
                                const mostRecent =
                                    this.sessions.length > 0
                                        ? this.sessions.reduce(
                                            (latest, session) =>
                                                session.updatedAt > latest.updatedAt
                                                    ? session
                                                    : latest
                                        )
                                        : this.createSession();

                                this.switchToSession(mostRecent.id);

                                panel.webview.postMessage({
                                    type: "conversation",
                                    reset: true,
                                    messages: mostRecent.messages,
                                    changedFiles: mostRecent.changedFiles
                                });
                            }

                            await this.persistSessions();
                            this.postSessionState(panel);
                        }

                        return;
                    }

                    if (message?.type === "revealFile") {
                        const relativePath =
                            typeof message.path === "string"
                                ? message.path
                                : "";

                        if (relativePath) {
                            try {
                                const absolutePath =
                                    await this.workspaceTools.getAbsolutePath(
                                        relativePath
                                    );

                                const document =
                                    await vscode.workspace.openTextDocument(
                                        vscode.Uri.file(absolutePath)
                                    );

                                await vscode.window.showTextDocument(
                                    document,
                                    { preview: true }
                                );
                            } catch (error) {
                                const messageText =
                                    error instanceof Error
                                        ? error.message
                                        : String(error);

                                panel.webview.postMessage({
                                    type: "error",
                                    message: `Could not open ${relativePath}: ${messageText}`
                                });
                            }
                        }

                        return;
                    }

                    // =============================================
                    // PROVIDER
                    // =============================================

                    if (
                        message?.type ===
                        "getProviders"
                    ) {
                        this.postProviders(panel);

                        return;
                    }

                    // =============================================
                    // PROVIDER CREDENTIALS
                    // =============================================

                    if (
                        message?.type ===
                        "createCustomProvider"
                    ) {
                        try {
                            const result =
                                await this.providerCredentials
                                    .createCustom({
                                        name: typeof message.name === "string"
                                            ? message.name
                                            : "",
                                        baseUrl: typeof message.baseUrl === "string"
                                            ? message.baseUrl
                                            : "",
                                        model: typeof message.model === "string"
                                            ? message.model
                                            : "",
                                        description: typeof message.description === "string"
                                            ? message.description
                                            : undefined,
                                        enabled: message.enabled !== false,
                                        apiKey: typeof message.apiKey === "string"
                                            ? message.apiKey
                                            : undefined
                                    });

                            panel.webview.postMessage({
                                type: "customProviderSaved",
                                entry: result.entry,
                                message: result.message,
                                created: true
                            });
                            this.postProviders(panel);
                        } catch (error) {
                            panel.webview.postMessage({
                                type: "providerCredentialError",
                                message: error instanceof Error
                                    ? error.message
                                    : String(error)
                            });
                        }
                        return;
                    }

                    if (
                        message?.type ===
                        "updateCustomProvider"
                    ) {
                        const providerId = typeof message.providerId === "string"
                            ? message.providerId.trim()
                            : "";
                        if (!providerId) {
                            return;
                        }
                        try {
                            const result =
                                await this.providerCredentials
                                    .updateCustom(providerId, {
                                        name: typeof message.name === "string"
                                            ? message.name
                                            : undefined,
                                        baseUrl: typeof message.baseUrl === "string"
                                            ? message.baseUrl
                                            : undefined,
                                        model: typeof message.model === "string"
                                            ? message.model
                                            : undefined,
                                        description: typeof message.description === "string"
                                            ? message.description
                                            : undefined,
                                        enabled: typeof message.enabled === "boolean"
                                            ? message.enabled
                                            : undefined,
                                        apiKey: typeof message.apiKey === "string"
                                            ? message.apiKey
                                            : undefined
                                    });
                            panel.webview.postMessage({
                                type: "customProviderSaved",
                                entry: result.entry,
                                message: result.message,
                                created: false
                            });
                            this.postProviders(panel);
                        } catch (error) {
                            panel.webview.postMessage({
                                type: "providerCredentialError",
                                providerId,
                                message: error instanceof Error
                                    ? error.message
                                    : String(error)
                            });
                        }
                        return;
                    }

                    if (
                        message?.type === "deleteCustomProvider" ||
                        message?.type === "deleteProvider"
                    ) {
                        const customRequest =
                            message.type === "deleteCustomProvider";
                        const providerId = typeof message.providerId === "string"
                            ? message.providerId.trim()
                            : "";
                        const replacementProviderId =
                            typeof message.replacementProviderId === "string"
                                ? message.replacementProviderId.trim()
                                : undefined;

                        if (!providerId) {
                            const messageText =
                                "A provider ID is required to delete a provider.";

                            panel.webview.postMessage({
                                type: "providerCredentialError",
                                providerId,
                                message: messageText
                            });
                            vscode.window.showErrorMessage(
                                messageText
                            );

                            return;
                        }

                        try {
                            const result = customRequest
                                ? {
                                      ...(await this.providerCredentials
                                          .deleteCustom(
                                              providerId,
                                              { replacementProviderId }
                                          )),
                                      kind: "custom" as const
                                  }
                                : await this.providerCredentials
                                      .deleteProvider(
                                          providerId,
                                          { replacementProviderId }
                                      );

                            const successMessage =
                                result.kind === "custom"
                                    ? `Custom provider "${result.name}" deleted.`
                                    : `Provider "${result.name}" deleted.`;

                            panel.webview.postMessage({
                                type: customRequest
                                    ? "customProviderDeleted"
                                    : "providerDeleted",
                                providerId: result.providerId,
                                providerName: result.name,
                                providerKind: result.kind,
                                activeProviderId:
                                    result.activeProviderId,
                                activeProviderChanged:
                                    result.activeProviderChanged,
                                message: successMessage
                            });
                            this.postProviders(panel);

                            if (result.activeProviderChanged) {
                                const provider =
                                    this.providerManager.getProvider(
                                        result.activeProviderId
                                    );

                                panel.webview.postMessage({
                                    type: "providerSelected",
                                    provider:
                                        result.activeProviderId,
                                    name:
                                        provider?.name ??
                                        result.activeProviderId
                                });
                                this.postReaStatus(panel);
                            }

                            vscode.window.showInformationMessage(
                                successMessage
                            );
                        } catch (error) {
                            const messageText =
                                error instanceof Error
                                    ? error.message
                                    : String(error);

                            panel.webview.postMessage({
                                type: "providerCredentialError",
                                providerId,
                                message: messageText
                            });
                            vscode.window.showErrorMessage(
                                customRequest
                                    ? `Could not delete custom provider: ${messageText}`
                                    : `Could not delete provider: ${messageText}`
                            );
                        }
                        return;
                    }

                    if (
                        message?.type ===
                        "getProviderDirectory"
                    ) {
                        try {
                            const directory =
                                await this.providerCredentials
                                    .getDirectory();

                            panel.webview.postMessage({
                                type: "providerDirectory",
                                ...directory
                            });
                        } catch (error) {
                            panel.webview.postMessage({
                                type: "providerDirectoryError",
                                message:
                                    error instanceof Error
                                        ? error.message
                                        : String(error)
                            });
                        }

                        return;
                    }

                    if (
                        message?.type ===
                        "saveProviderCredentials"
                    ) {
                        const providerId =
                            typeof message.providerId === "string"
                                ? message.providerId.trim()
                                : "";

                        if (!providerId) {
                            return;
                        }

                        try {
                            const result =
                                await this.providerCredentials.save(
                                    providerId,
                                    {
                                        apiKey:
                                            typeof message.apiKey === "string"
                                                ? message.apiKey
                                                : undefined,
                                        baseUrl:
                                            typeof message.baseUrl === "string"
                                                ? message.baseUrl
                                                : undefined
                                    }
                                );

                            panel.webview.postMessage({
                                type: "providerCredentialSaved",
                                providerId,
                                entry: result.entry,
                                message: result.message
                            });

                            /*
                             * Credential edits never change the active
                             * provider or model. Only the provider list
                             * is refreshed so a newly configured
                             * provider becomes selectable.
                             */
                            this.postProviders(panel);
                        } catch (error) {
                            panel.webview.postMessage({
                                type: "providerCredentialError",
                                providerId,
                                message:
                                    error instanceof Error
                                        ? error.message
                                        : String(error)
                            });
                        }

                        return;
                    }

                    if (
                        message?.type ===
                        "removeProviderCredentials"
                    ) {
                        const providerId =
                            typeof message.providerId === "string"
                                ? message.providerId.trim()
                                : "";

                        if (!providerId) {
                            return;
                        }

                        try {
                            const result =
                                await this.providerCredentials.remove(
                                    providerId
                                );

                            panel.webview.postMessage({
                                type: "providerCredentialRemoved",
                                providerId,
                                entry: result.entry,
                                message: result.message
                            });

                            this.postProviders(panel);
                        } catch (error) {
                            panel.webview.postMessage({
                                type: "providerCredentialError",
                                providerId,
                                message:
                                    error instanceof Error
                                        ? error.message
                                        : String(error)
                            });
                        }

                        return;
                    }

                    if (
                        message?.type ===
                        "testProviderConnection"
                    ) {
                        const providerId =
                            typeof message.providerId === "string"
                                ? message.providerId.trim()
                                : "";
                        const requestId =
                            typeof message.requestId === "string"
                                ? message.requestId
                                : undefined;

                        if (!providerId) {
                            panel.webview.postMessage({
                                type: "providerTestResult",
                                requestId,
                                providerId: "",
                                ok: false,
                                message:
                                    "No provider was selected for the connection test.",
                                authentication: "Not tested.",
                                modelStatus: "not-checked"
                            });
                            return;
                        }

                        try {
                            const result =
                                await this.providerCredentials.test(
                                    providerId,
                                    {
                                        apiKey:
                                            typeof message.apiKey === "string"
                                                ? message.apiKey
                                                : undefined,
                                        baseUrl:
                                            typeof message.baseUrl === "string"
                                                ? message.baseUrl
                                                : undefined,
                                        model:
                                            typeof message.model === "string"
                                                ? message.model
                                                : undefined,
                                        name:
                                            typeof message.name === "string"
                                                ? message.name
                                                : undefined,
                                        unsaved:
                                            message.unsaved === true
                                    }
                                );

                            panel.webview.postMessage({
                                type: "providerTestResult",
                                requestId,
                                providerId,
                                ...result
                            });
                        } catch (error) {
                            panel.webview.postMessage({
                                type: "providerTestResult",
                                requestId,
                                providerId,
                                ok: false,
                                message:
                                    error instanceof Error
                                        ? error.message
                                        : String(error),
                                authentication: "Not tested.",
                                modelStatus: "not-checked"
                            });
                        }

                        return;
                    }

                    if (
                        message?.type ===
                        "setProvider"
                    ) {
                        const selectedProvider =
                            typeof message.provider === "string"
                                ? message.provider.trim()
                                : "";

                        if (!selectedProvider) {
                            return;
                        }

                        if (
                            !this.providerManager.hasProvider(
                                selectedProvider
                            )
                        ) {
                            panel.webview.postMessage({
                                type: "providerError",
                                message:
                                    `Unknown provider: ${selectedProvider}`
                            });

                            return;
                        }

                        try {
                            this.providerManager.setActiveProvider(
                                selectedProvider
                            );

                            const configuration =
                                vscode.workspace
                                    .getConfiguration(
                                        "localsatur"
                                    );

                            const target =
                                vscode.workspace.workspaceFolders?.length
                                    ? vscode.ConfigurationTarget.Workspace
                                    : vscode.ConfigurationTarget.Global;

                            await configuration.update(
                                "provider",
                                selectedProvider,
                                target
                            );

                            const provider =
                                this.providerManager.getProvider(
                                    selectedProvider
                                );

                            panel.webview.postMessage({
                                type: "providerSelected",
                                provider: selectedProvider,
                                name:
                                    provider?.name ??
                                    selectedProvider
                            });

                            this.postReaStatus(panel);

                            panel.webview.postMessage({
                                type: "status",
                                status:
                                    `Provider: ${
                                        provider?.name ??
                                        selectedProvider
                                    }`
                            });
                        } catch (error) {
                            const errorMessage =
                                error instanceof Error
                                    ? error.message
                                    : String(error);

                            panel.webview.postMessage({
                                type: "providerError",
                                message: errorMessage
                            });
                        }

                        return;
                    }

                    if (
                        message?.type ===
                        "setProviderApiKey"
                    ) {
                        await vscode.commands.executeCommand(
                            "localsatur.setProviderApiKey"
                        );

                        return;
                    }

                    // =============================================
                    // PROVIDER MODELS
                    // =============================================

                    if (
                        message?.type ===
                        "getModels"
                    ) {
                        if (message.forceRefresh === true) {
                            this.capabilityService.clearCache();
                        }

                        try {
                            const provider =
                                this.providerManager.getActiveProvider();

                            if (!provider) {
                                throw new Error(
                                    "No active AI provider is available"
                                );
                            }

                            const customModel =
                                getConfiguredProviderModel(provider.id);

                            const discoveryStarted =
                                Date.now();

                            console.log(
                                `[LocalSatur] getModels: provider=${provider.id} customModel=${customModel ?? "(none)"}`
                            );

                            /*
                             * A custom endpoint is configured with a
                             * model the user explicitly entered. Some
                             * compatible endpoints do not implement
                             * /models (or omit the configured model),
                             * so fall back to that model instead of
                             * showing an empty selector.
                             *
                             * The whole discovery is bounded by a
                             * watchdog so a provider that stalls (no
                             * matter where: DNS, connect, body read,
                             * or a stuck internal promise) can never
                             * leave the model selector stuck on
                             * "Loading models...".
                             */
                            const models =
                                await this.withTimeout(
                                    resolveProviderModels(
                                        provider,
                                        customModel,
                                        () => this.providerManager.getModels(
                                            provider.id
                                        )
                                    ),
                                    MODEL_LOAD_WATCHDOG_MS,
                                    `Loading ${provider.name} models timed out after ${MODEL_LOAD_WATCHDOG_MS / 1000}s. Check your connection or try again.`
                                );

                            console.log(
                                `[LocalSatur] getModels: ${models.length} model(s) in ${Date.now() - discoveryStarted}ms`
                            );

                            const modelDetails =
                                models.map(model => ({
                                    name: model.id,
                                    model: model.id,
                                    capabilities:
                                        model.capabilities ?? [],
                                    supportsVision:
                                        model.supportsVision,
                                    supportsTools:
                                        model.toolSupport?.denied === true
                                            ? false
                                            : model.toolSupport?.advertised === true ||
                                                  model.capabilities?.includes("tools")
                                                ? true
                                                : undefined,
                                    cost:
                                        model.cost ?? "unknown",
                                    pricing: model.pricing
                                }));

                            const modelSetting =
                                getModelSetting(provider.id);

                            const currentModel =
                                customModel ??
                                vscode.workspace
                                    .getConfiguration(modelSetting.section)
                                    .get<string>(
                                        modelSetting.key,
                                        provider.id === "ollama"
                                            ? "qwen3:8b-16k"
                                            : modelDetails[0]?.name ??
                                                ""
                                    );

                            panel.webview.postMessage({
                                type: "models",
                                provider: provider.id,
                                models: modelDetails,
                                selectedModel: currentModel
                            });
                        } catch (error) {
                            const errorMessage =
                                error instanceof Error
                                    ? error.message
                                    : String(error);

                            panel.webview.postMessage({
                                type: "modelsError",
                                message: errorMessage
                            });
                        }

                        return;
                    }

                    // =============================================
                    // SELECT PROVIDER MODEL
                    // =============================================

                    if (
                        message?.type ===
                        "setModel"
                    ) {
                        const selectedModel =
                            typeof message.model === "string"
                                ? message.model.trim()
                                : "";

                        if (!selectedModel) {
                            return;
                        }

                        try {
                            const provider =
                                this.providerManager.getActiveProvider();

                            if (!provider) {
                                throw new Error(
                                    "No active AI provider is available"
                                );
                            }

                            const customModel =
                                getConfiguredProviderModel(provider.id);

                            const models =
                                await resolveProviderModels(
                                    provider,
                                    customModel,
                                    () => this.providerManager.getModels(
                                        provider.id
                                    )
                                );

                            const modelExists =
                                models.some(
                                    model =>
                                        model.id === selectedModel
                                );

                            if (
                                !modelExists &&
                                !customModel
                            ) {
                                throw new Error(
                                    `${provider.name} model not found: ${selectedModel}`
                                );
                            }

                            if (customModel) {
                                await this.providerCredentials.updateCustom(
                                    provider.id,
                                    { model: selectedModel }
                                );
                            } else {
                                const target =
                                    vscode.workspace.workspaceFolders?.length
                                        ? vscode.ConfigurationTarget.Workspace
                                        : vscode.ConfigurationTarget.Global;

                                const modelSetting =
                                    getModelSetting(provider.id);

                                const configuration =
                                    vscode.workspace.getConfiguration(
                                        modelSetting.section
                                    );

                                await configuration.update(
                                    modelSetting.key,
                                    selectedModel,
                                    target
                                );
                            }

                            panel.webview.postMessage({
                                type: "modelSelected",
                                model: selectedModel
                            });
                        } catch (error) {
                            const errorMessage =
                                error instanceof Error
                                    ? error.message
                                    : String(error);

                            panel.webview.postMessage({
                                type: "modelsError",
                                message: errorMessage
                            });
                        }

                        return;
                    }

                    // =============================================
                    // MODEL CAPABILITIES
                    // =============================================

                    if (
                        message?.type ===
                        "getModelCapabilities"
                    ) {
                        const requestId =
                            message.requestId;

                        const requestedProvider =
                            typeof message.provider ===
                            "string"
                                ? message.provider.trim()
                                : "";

                        const providerId =
                            requestedProvider ||
                            this.providerManager
                                .getActiveProviderId();

                        const provider =
                            this.providerManager.getProvider(
                                providerId
                            );

                        let modelId =
                            typeof message.model ===
                            "string"
                                ? message.model.trim()
                                : "";

                        if (!modelId && provider) {
                            const modelSetting =
                                getModelSetting(
                                    provider.id
                                );

                            modelId =
                                vscode.workspace
                                    .getConfiguration(
                                        modelSetting.section
                                    )
                                    .get<string>(
                                        modelSetting.key,
                                        ""
                                    ) || "";
                        }

                        if (!provider || !modelId) {
                            panel.webview.postMessage({
                                type: "modelCapabilities",
                                requestId,
                                provider: providerId,
                                model: modelId,
                                report:
                                    createUnknownCapabilityReport(
                                        providerId,
                                        modelId,
                                        "No provider or model is selected.",
                                        "unavailable"
                                    )
                            });

                            return;
                        }

                        try {
                            /*
                             * Ollama is detected directly through its
                             * native POST /api/show endpoint inside the
                             * capability service. Other providers use
                             * the metadata already exposed by their own
                             * model-list adapter, so only fetch that
                             * catalog when it is not Ollama.
                             */
                            let modelMetadata:
                                | Awaited<
                                      ReturnType<
                                          typeof resolveProviderModels
                                      >
                                  >[number]
                                | undefined;

                            if (provider.id !== "ollama") {
                                try {
                                    const customModel =
                                        getConfiguredProviderModel(
                                            provider.id
                                        );

                                    const models =
                                        await this.withTimeout(
                                            resolveProviderModels(
                                                provider,
                                                customModel,
                                                () =>
                                                    this.providerManager.getModels(
                                                        provider.id
                                                    )
                                            ),
                                            20_000,
                                            "Loading model metadata timed out."
                                        );

                                    modelMetadata =
                                        models.find(
                                            model =>
                                                model.id ===
                                                    modelId ||
                                                model.name ===
                                                    modelId
                                        );
                                } catch {
                                    // Missing metadata leaves capabilities unknown.
                                }
                            }

                            const report =
                                await this.capabilityService.getCapabilities(
                                    provider.id,
                                    modelId,
                                    modelMetadata,
                                    provider,
                                    {
                                        forceRefresh:
                                            message.forceRefresh ===
                                            true
                                    }
                                );

                            panel.webview.postMessage({
                                type: "modelCapabilities",
                                requestId,
                                provider: provider.id,
                                model: modelId,
                                report
                            });
                        } catch (error) {
                            panel.webview.postMessage({
                                type: "modelCapabilities",
                                requestId,
                                provider: provider.id,
                                model: modelId,
                                report:
                                    createUnknownCapabilityReport(
                                        provider.id,
                                        modelId,
                                        error instanceof Error
                                            ? error.message
                                            : String(error),
                                        "unavailable"
                                    )
                            });
                        }

                        return;
                    }

                    // =============================================
                    // WORKSPACE ATTACHMENTS
                    // =============================================

                    if (message?.type === "openWorkspaceDashboard") {
                        try {
                            const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
                            if (!workspaceFolder) {
                                throw new Error("Open a workspace folder before managing workspace files.");
                            }
                            const files = await vscode.workspace.findFiles("**/*", "**/{node_modules,.git,.venv,dist,out}/**", 2000);
                            const items = [];
                            for (const uri of files) {
                                try {
                                    const stat = await vscode.workspace.fs.stat(uri);
                                    if (stat.type & vscode.FileType.File) {
                                        items.push({ path: vscode.workspace.asRelativePath(uri, false), size: stat.size });
                                    }
                                } catch {
                                    // Ignore unreadable files while building the dashboard list.
                                }
                            }
                            items.sort((a, b) => a.path.localeCompare(b.path));
                            panel.webview.postMessage({ type: "workspaceFiles", files: items });
                        } catch (error) {
                            panel.webview.postMessage({ type: "attachmentError", message: error instanceof Error ? error.message : String(error) });
                        }
                        return;
                    }

                    if (message?.type === "addWorkspaceFiles") {
                        try {
                            if (!vscode.workspace.workspaceFolders?.[0]) {
                                throw new Error("Open a workspace folder before adding workspace files.");
                            }
                            const paths = Array.isArray(message.paths) ? message.paths.filter((value: unknown): value is string => typeof value === "string") : [];
                            let totalSize = 0;
                            for (const relativePath of paths) {
                                const uri = vscode.Uri.file(await this.workspaceTools.getAbsolutePath(relativePath));
                                const stat = await vscode.workspace.fs.stat(uri);
                                if (!(stat.type & vscode.FileType.File)) {
                                    continue;
                                }
                                if (stat.size > MAX_TEXT_ATTACHMENT_SIZE) {
                                    throw new Error(`${relativePath} is too large. The maximum size is 1 MB.`);
                                }
                                totalSize += stat.size;
                                if (totalSize > MAX_TOTAL_ATTACHMENT_SIZE) {
                                    throw new Error("The selected workspace files exceed the 5 MB total attachment limit.");
                                }
                                const content = await this.workspaceTools.readFile(relativePath);
                                panel.webview.postMessage({ type: "workspaceAttachment", attachment: { name: path.basename(relativePath), path: relativePath, type: "text/plain", size: stat.size, content } });
                            }
                        } catch (error) {
                            panel.webview.postMessage({ type: "attachmentError", message: error instanceof Error ? error.message : String(error) });
                        }
                        return;
                    }

                    if (message?.type === "deleteWorkspaceFiles") {
                        try {
                            if (!vscode.workspace.workspaceFolders?.[0]) {
                                throw new Error("Open a workspace folder before deleting workspace files.");
                            }
                            const paths = Array.isArray(message.paths) ? message.paths.filter((value: unknown): value is string => typeof value === "string") : [];
                            if (paths.length === 0) {
                                panel.webview.postMessage({ type: "workspaceDeleteCancelled" });
                                return;
                            }
                            const confirmation = await vscode.window.showWarningMessage(
                                paths.length === 1 ? `Move "${paths[0]}" to the Recycle Bin?` : `Move ${paths.length} selected files to the Recycle Bin?`,
                                { modal: true, detail: "The selected files will be moved to the Recycle Bin and can normally be restored from there." },
                                "Move to Recycle Bin"
                            );
                            if (confirmation !== "Move to Recycle Bin") {
                                panel.webview.postMessage({ type: "workspaceDeleteCancelled" });
                                return;
                            }
                            const deletedPaths: string[] = [];
                            const failures: string[] = [];

                            for (const relativePath of paths) {
                                try {
                                    const uri = vscode.Uri.file(await this.workspaceTools.getAbsolutePath(relativePath));
                                    await vscode.workspace.fs.delete(uri, { useTrash: true, recursive: false });
                                    deletedPaths.push(relativePath);
                                } catch (error) {
                                    failures.push(
                                        relativePath + ": " +
                                        (error instanceof Error ? error.message : String(error))
                                    );
                                }
                            }

                            panel.webview.postMessage({ type: "workspaceFilesDeleted", paths: deletedPaths });

                            if (failures.length > 0) {
                                panel.webview.postMessage({ type: "attachmentError", message: "Could not delete " + failures.join("; ") });
                            }
                        } catch (error) {
                            panel.webview.postMessage({ type: "attachmentError", message: error instanceof Error ? error.message : String(error) });
                        }
                        return;
                    }

                    // CHAT / AGENT
                    // =============================================

                    if (message?.type === "cancelChat") {
                        if (!this.activeRun) {
                            return;
                        }

                        // Reject any outstanding approval cards so a
                        // tool call waiting on one unwinds cleanly.
                        this.permissions.cancelPending();

                        this.activeRun.cancel.cancel();
                        this.postToWebview(panel, {
                            type: "status",
                            status: "Canceling..."
                        });
                        return;
                    }

                    if (message?.type === "pauseChat") {
                        if (!this.activeRun) {
                            return;
                        }

                        /*
                         * Pause is graceful: the engine stops at the
                         * next safe boundary and writes a resumable
                         * checkpoint. Cancellation remains the
                         * immediate stop path.
                         */
                        this.activeRun.pause.cancel();

                        this.postToWebview(panel, {
                            type: "status",
                            status:
                                "Pausing after the current step..."
                        });
                        return;
                    }

                    if (message?.type === "resumeCheckpoint") {
                        if (this.activeRun) {
                            panel.webview.postMessage({
                                type: "error",
                                message:
                                    "A request is already running. Stop it before resuming a checkpoint."
                            });
                            return;
                        }

                        const checkpoint =
                            this.checkpointStore.latestResumable();

                        if (!checkpoint) {
                            panel.webview.postMessage({
                                type: "error",
                                message:
                                    "No resumable execution checkpoint was found."
                            });
                            return;
                        }

                        await this.resumeFromCheckpoint(
                            panel,
                            checkpoint
                        );
                        return;
                    }

                    if (message?.type === "retryFailedOperation") {
                        if (this.activeRun) {
                            panel.webview.postMessage({
                                type: "error",
                                message:
                                    "A request is already running. Stop it before retrying."
                            });
                            return;
                        }

                        const checkpoint =
                            this.checkpointStore.latestResumable();

                        if (!checkpoint) {
                            panel.webview.postMessage({
                                type: "error",
                                message:
                                    "No saved task checkpoint is available to retry."
                            });
                            return;
                        }

                        await this.resumeFromCheckpoint(
                            panel,
                            checkpoint
                        );
                        return;
                    }

                    if (message?.type === "cancelBackgroundCommand") {
                        const opId =
                            typeof message.operationId === "string"
                                ? message.operationId
                                : "";
                        if (opId) {
                            this.backgroundMonitor.cancel(opId);
                            if (this.lastLiveSnapshot) {
                                this.postLiveSnapshot(panel, {
                                    ...this.lastLiveSnapshot,
                                    backgroundCommands:
                                        this.backgroundMonitor.getSnapshotList()
                                });
                            }
                        }
                        return;
                    }

                    if (message?.type === "getBackgroundCommandOutput") {
                        const opId =
                            typeof message.operationId === "string"
                                ? message.operationId
                                : "";
                        const output = opId
                            ? this.backgroundMonitor.getCommandOutput(opId)
                            : undefined;
                        this.postToWebview(panel, {
                            type: "backgroundCommandOutput",
                            output: output ?? null
                        });
                        return;
                    }

                    if (message?.type === "getLiveActivityState") {
                        if (this.lastLiveSnapshot) {
                            this.postLiveSnapshot(panel, this.lastLiveSnapshot);
                        }
                        return;
                    }

                    if (message?.type === "openModifiedFile") {
                        const relPath =
                            typeof message.path === "string"
                                ? message.path
                                : "";
                        if (relPath) {
                            try {
                                const absPath =
                                    await this.workspaceTools.getAbsolutePath(relPath);
                                const doc =
                                    await vscode.workspace.openTextDocument(
                                        vscode.Uri.file(absPath)
                                    );
                                await vscode.window.showTextDocument(doc, {
                                    preview: true
                                });
                            } catch (err) {
                                this.postToWebview(panel, {
                                    type: "error",
                                    message: `Could not open ${relPath}: ${err instanceof Error ? err.message : String(err)}`
                                });
                            }
                        }
                        return;
                    }

                    if (
                        message?.type ===
                        "configureExecution"
                    ) {
                        /*
                         * Open the existing settings UI instead of
                         * implementing a second, divergent editor.
                         */
                        await vscode.commands.executeCommand(
                            "workbench.action.openSettings",
                            "localsatur.agent"
                        );
                        return;
                    }

                    if (
                        message?.type ===
                        "setAutoContinuation"
                    ) {
                        const enabled =
                            message.enabled === true;

                        await vscode.workspace
                            .getConfiguration(
                                "localsatur.agent"
                            )
                            .update(
                                "autoContinuation",
                                enabled,
                                vscode.ConfigurationTarget
                                    .Workspace
                            );

                        this.postExecutionState(panel);
                        return;
                    }

                    if (
                        message?.type ===
                        "chat"
                    ) {
                        const turnId =
                            typeof message.turnId === "string" &&
                            message.turnId.trim()
                                ? message.turnId
                                : randomUUID();
                        const userMessageId =
                            typeof message.userMessageId === "string" &&
                            message.userMessageId.trim()
                                ? message.userMessageId
                                : randomUUID();
                        const assistantMessageId =
                            typeof message.assistantMessageId === "string" &&
                            message.assistantMessageId.trim()
                                ? message.assistantMessageId
                                : randomUUID();
                        const scope: TurnScope = {
                            turnId,
                            messageId: assistantMessageId
                        };

                        const content =
                            typeof message.content ===
                            "string"
                                ? message.content.trim()
                                : "";

                        const attachmentContext =
                            buildAttachmentContext(
                                content,
                                message.attachments
                            );

                        const requestContent =
                            attachmentContext.prompt;

                        const mode = message.mode;

                        if (
                            mode !== "ask" &&
                            mode !== "plan" &&
                            mode !== "agent"
                        ) {
                            panel.webview.postMessage({
                                type: "error",
                                messageId: assistantMessageId,
                                turnId,
                                message: "Choose Ask, Plan, or Agent mode before sending."
                            });
                            return;
                        }

                        const hasAttachments =
                            Array.isArray(message.attachments) &&
                            message.attachments.length > 0;

                        if (!content && !hasAttachments) {
                            return;
                        }

                        if (this.activeRun) {
                            panel.webview.postMessage({
                                type: "error",
                                messageId: assistantMessageId,
                                turnId,
                                message: "A request is already running. Stop it before starting another request."
                            });
                            return;
                        }

                        const requestCancellation =
                            new vscode.CancellationTokenSource();
                        const pauseRequest =
                            new vscode.CancellationTokenSource();
                        this.activeRun = {
                            cancel: requestCancellation,
                            pause: pauseRequest,
                            panel,
                            turnId,
                            assistantMessageId
                        };

                        /* Bind the run to the session that existed when
                         * the user pressed Send. The transcript is
                         * passed by value to the engine and the result
                         * is written back to this same session, so a
                         * late result can never be filed under a
                         * different conversation.
                         */
                        const runSession =
                            this.ensureActiveSession();
                        const runSessionId = runSession.id;

                        /*
                         * Confirm the stable assistant message for this
                         * turn immediately. The webview creates its
                         * placeholder on submit with the same IDs, so
                         * every later chunk, tool event, reset and
                         * terminal message targets one DOM element.
                         */
                        this.postToWebview(panel, {
                            type: "turnStart",
                            turnId,
                            userMessageId,
                            messageId: assistantMessageId,
                            assistantMessageId,
                            timestamp: Date.now(),
                            mode
                        });

                        this.postToWebview(panel, {
                            type: "status",
                            status: "Thinking",
                            turnId,
                            messageId: assistantMessageId
                        });

                        try {
                            const result =
                                await this.agent.run(
                                    requestContent,
                                    async (chunk) => {
                                        if (!chunk) {
                                            return;
                                        }

                                        this.postToWebview(panel, {
                                            type:
                                                "stream",

                                            content:
                                                chunk,

                                            messageId:
                                                assistantMessageId,

                                            turnId,

                                            timestamp:
                                                Date.now()
                                        });
                                    },
                                    mode,
                                    turnsToChatMessages(runSession.messages),
                                    {
                                        cancellationToken:
                                            requestCancellation.token,
                                        pauseToken:
                                            pauseRequest.token,
                                        sessionId:
                                            runSessionId,
                                        messageId:
                                            assistantMessageId,
                                        permissionMode:
                                            this.permissions.getMode(),
                                        images:
                                            attachmentContext.images,
                                        backgroundMonitor:
                                            this.backgroundMonitor,
                                        onActivity: async activity => {
                                            // Live activity feed: tool
                                            // calls, file operations,
                                            // warnings and progress reach
                                            // the chat timeline as
                                            // translated user updates.
                                            this.postActivity(
                                                panel,
                                                activity,
                                                scope
                                            );
                                        },
                                        onActivityEvent: (event, snapshot) => {
                                            this.postActivityEvent(
                                                panel,
                                                event,
                                                scope
                                            );
                                            this.postLiveSnapshot(
                                                panel,
                                                snapshot,
                                                scope
                                            );
                                        },
                                        onLiveSnapshot: snapshot => {
                                            this.postLiveSnapshot(
                                                panel,
                                                snapshot,
                                                scope
                                            );
                                        },
                                        onStreamReset: () => {
                                            this.postToWebview(panel, {
                                                type: "streamReset",
                                                messageId: assistantMessageId,
                                                turnId
                                            });
                                        },
                                        onProgress: snapshot => {
                                            this.postProgress(
                                                panel,
                                                snapshot,
                                                scope
                                            );
                                        },
                                        onCheckpoint: () => {
                                            this.postExecutionState(
                                                panel
                                            );
                                        },
                                        onExecutionStatus:
                                            status => {
                                                this.lastExecutionStatus =
                                                    status;
                                                if (
                                                    this.activeRun
                                                ) {
                                                    this.activeRun.lastExecutionStatus =
                                                        status;
                                                }
                                                this.postExecutionState(
                                                    panel
                                                );
                                            }
                                    }
                                );

                            const attachedNames =
                                Array.isArray(message.attachments)
                                    ? message.attachments
                                        .map((attachment: ChatAttachment) => attachment.name)
                                        .filter((name: unknown): name is string => typeof name === "string")
                                    : [];

                            const historyContent = [
                                content.slice(0, 12000),
                                attachedNames.length > 0
                                    ? `[Attached files from prior turn: ${attachedNames.join(", ")}; file contents are not retained in history.]`
                                    : ""
                            ]
                                .filter(Boolean)
                                .join("\n\n");

                            /*
                             * Resolve the session captured at request
                             * start. Session changes are blocked while
                             * a run is active, but this fallback keeps
                             * the result attached to the originating
                             * conversation even if the session list
                             * changed underneath us.
                             */
                            const activeSession =
                                this.sessions.find(
                                    session =>
                                        session.id ===
                                        runSessionId
                                ) ?? runSession;

                            activeSession.messages.push(
                                {
                                    id: userMessageId,
                                    turnId,
                                    role: "user",
                                    content: historyContent || "Attached files",
                                    timestamp: Date.now()
                                },
                                {
                                    id: assistantMessageId,
                                    turnId,
                                    role: "assistant",
                                    content: result.content.slice(0, 12000),
                                    timestamp: Date.now()
                                }
                            );

                            if (activeSession.messages.length > MAX_SESSION_MESSAGES) {
                                activeSession.messages.splice(
                                    0,
                                    activeSession.messages.length - MAX_SESSION_MESSAGES
                                );
                            }

                            if (
                                activeSession.title === "New session" &&
                                historyContent
                            ) {
                                activeSession.title =
                                    sessionTitleFromMessage(historyContent);
                            }

                            activeSession.updatedAt = Date.now();

                            await this.persistSessions();
                            this.postSessionState(panel);

                            this.postToWebview(panel, {
                                type: "response",
                                messageId: assistantMessageId,
                                turnId,
                                content:
                                    result.content,

                                steps:
                                    result.steps,

                                activitySnapshot:
                                    result.activitySnapshot,

                                outcome:
                                    stopReasonUserLabel(
                                        result.stopReason,
                                        result.maxIterationsReached
                                    )
                            });

                            if (result.plan) {
                                this.postToWebview(panel, {
                                    type: "plan",
                                    plan: result.plan,
                                    messageId: assistantMessageId,
                                    turnId
                                });
                            }

                            // =====================================
                            // EDIT PROPOSALS
                            // =====================================

                            for (
                                const proposalId
                                of result.proposals
                            ) {
                                const proposal =
                                    this.toolManager.getProposal(
                                        proposalId
                                    );

                                if (!proposal) {
                                    continue;
                                }

                                this.postToWebview(panel, {
                                    type:
                                        "editProposal",

                                    proposal: {
                                        id:
                                            proposal.id,

                                        path:
                                            proposal.path,

                                        reason:
                                            proposal.reason,

                                        operation:
                                            proposal.operation ?? "write",

                                        targetPath:
                                            proposal.targetPath,

                                        createdAt:
                                            proposal.createdAt,

                                        isNewFile:
                                            proposal.isNewFile === true,

                                        workspaceRoot:
                                            this.workspaceTools.getWorkspaceInfo()
                                                ?.root
                                    }
                                });
                            }

                            this.postToWebview(panel, {
                                type: "status",
                                status: stopReasonUserLabel(
                                    result.stopReason,
                                    result.maxIterationsReached
                                ).label,
                                turnId,
                                messageId: assistantMessageId
                            });

                            // Refresh the checkpoint bar for every terminal
                            // state: a completed task must clear a stale
                            // resumable checkpoint from an earlier run.
                            // Done in finally, after the active request is
                            // cleared, so Resume is enabled again.
                        } catch (error) {
                            const canceled =
                                requestCancellation.token
                                    .isCancellationRequested ||
                                error instanceof ProviderCanceledError;
                            const errorMessage =
                                friendlyChatError(error);

                            if (canceled) {
                                this.postToWebview(panel, {
                                    type: "response",
                                    messageId: assistantMessageId,
                                    turnId,
                                    content:
                                        "Request canceled. No unapproved changes were applied."
                                });
                                this.postToWebview(panel, {
                                    type: "status",
                                    status: "Canceled",
                                    turnId,
                                    messageId: assistantMessageId
                                });
                            } else {
                                this.postToWebview(panel, {
                                    type: "error",
                                    messageId: assistantMessageId,
                                    turnId,
                                    message: errorMessage,
                                    recoverable: true
                                });
                                this.postToWebview(panel, {
                                    type: "status",
                                    status: "Failed",
                                    turnId,
                                    messageId: assistantMessageId
                                });
                            }
                        } finally {
                            if (
                                this.activeRun?.cancel ===
                                requestCancellation
                            ) {
                                this.activeRun = undefined;
                            }

                            requestCancellation.dispose();
                            pauseRequest.dispose();

                            this.postExecutionState(panel);
                        }

                        return;
                    }

                    // =============================================
                    // APPROVE EDIT
                    // =============================================

                    if (
                        message?.type ===
                        "approveEdit"
                    ) {
                        const proposalId =
                            message.proposalId;

                        if (
                            typeof proposalId !==
                            "string"
                        ) {
                            return;
                        }

                        const proposal =
                            this.toolManager.getProposal(
                                proposalId
                            );

                        if (!proposal) {
                            panel.webview.postMessage({
                                type:
                                    "error",

                                message:
                                    "Edit proposal not found or expired."
                            });

                            return;
                        }

                        const confirmation =
                            await vscode.window.showWarningMessage(
                                `Apply edit to ${proposal.path}?`,
                                {
                                    modal:
                                        true
                                },
                                "Apply Edit"
                            );

                        if (
                            confirmation !==
                            "Apply Edit"
                        ) {
                            return;
                        }

                        try {
                            await this.toolManager.applyProposal(
                                proposalId
                            );

                            // Reconcile the successful workspace mutation with
                            // the original task checkpoint. This is deliberately
                            // after applyProposal resolves; rejection/failure
                            // must never become implementation evidence.
                            await this.recordAppliedProposalProgress(
                                proposalId
                            );

                            // Track the change for the session (PRD FR-011).
                            if (
                                proposal.operation === "write" ||
                                proposal.operation === "replace" ||
                                proposal.operation === "delete" ||
                                proposal.operation === "rename"
                            ) {
                                const recordedOperation =
                                    proposal.operation === "write" ||
                                    proposal.operation === "replace"
                                        ? "edit"
                                        : proposal.operation;

                                const activeSession =
                                    this.ensureActiveSession();

                                activeSession.changedFiles = recordChangedFile(
                                    activeSession.changedFiles,
                                    {
                                        path: proposal.path,
                                        targetPath:
                                            proposal.operation === "rename"
                                                ? proposal.targetPath as string
                                                : undefined,
                                        operation: recordedOperation,
                                        timestamp: Date.now()
                                    }
                                );

                                activeSession.updatedAt = Date.now();

                                await this.persistSessions();

                                panel.webview.postMessage({
                                    type: "changedFiles",
                                    changedFiles: activeSession.changedFiles
                                });
                                this.postSessionState(panel);
                            }

                            panel.webview.postMessage({
                                type:
                                    "editApplied",

                                proposalId
                            });

                            if (this.lastLiveSnapshot) {
                                const normalizedPath = proposal.path.replace(/\\/g, "/");
                                const modifiedFiles = this.lastLiveSnapshot.modifiedFiles.includes(normalizedPath)
                                    ? this.lastLiveSnapshot.modifiedFiles
                                    : [...this.lastLiveSnapshot.modifiedFiles, normalizedPath];
                                this.postLiveSnapshot(panel, {
                                    ...this.lastLiveSnapshot,
                                    modifiedFiles,
                                    metrics: {
                                        ...this.lastLiveSnapshot.metrics,
                                        filesModified: modifiedFiles.length
                                    },
                                    lastSuccessfulOperation: `Applied ${proposal.operation ?? "write"} to ${normalizedPath}`
                                });
                            }

                            panel.webview.postMessage({
                                type:
                                    "response",

                                content:
                                    proposal.operation === "delete"
                                        ? `Deleted ${proposal.path}. A timestamped backup was saved to the LocalSatur AI storage folder.`
                                        : proposal.operation === "rename"
                                            ? `Renamed ${proposal.path} to ${proposal.targetPath}.`
                                            : `Edit applied successfully to ${proposal.path}.`
                            });

                            if (proposal.operation === "delete") {
                                return;
                            }

                            const absolutePath =
                                await this.workspaceTools.getAbsolutePath(
                                    proposal.operation === "rename"
                                        ? proposal.targetPath as string
                                        : proposal.path
                                );

                            const document =
                                await vscode.workspace.openTextDocument(
                                    vscode.Uri.file(
                                        absolutePath
                                    )
                                );

                            await vscode.window.showTextDocument(
                                document,
                                {
                                    preview:
                                        false
                                }
                            );
                        } catch (error) {
                            const message =
                                error instanceof Error
                                    ? error.message
                                    : String(error);

                            panel.webview.postMessage({
                                type:
                                    "error",

                                message:
                                    `Could not apply edit: ${message}`
                            });
                        }

                        return;
                    }

                    // =============================================
                    // REJECT EDIT
                    // =============================================

                    if (
                        message?.type ===
                        "rejectEdit"
                    ) {
                        const proposalId =
                            message.proposalId;

                        if (
                            typeof proposalId !==
                            "string"
                        ) {
                            return;
                        }

                        const proposal =
                            this.toolManager.getProposal(
                                proposalId
                            );

                        if (!proposal) {
                            return;
                        }

                        this.toolManager.removeProposal(
                            proposalId
                        );

                        panel.webview.postMessage({
                            type:
                                "editRejected",

                            proposalId
                        });

                        panel.webview.postMessage({
                            type:
                                "response",

                            content:
                                `Edit proposal rejected for ${proposal.path}.`
                        });

                        return;
                    }

                    // =============================================
                    // REVIEW DIFF
                    // =============================================

                    if (
                        message?.type ===
                        "reviewEdit"
                    ) {
                        const proposalId =
                            message.proposalId;

                        if (
                            typeof proposalId !==
                            "string"
                        ) {
                            return;
                        }

                        await showProposalDiff(
                            this.toolManager,
                            this.workspaceTools,
                            proposalId
                        );

                        return;
                    }

                    // =============================================
                    // AGENT PERMISSIONS (PRD Scope B/C)
                    // =============================================

                    if (
                        message?.type ===
                        "getPermissionState"
                    ) {
                        this.postPermissionState(panel);
                        return;
                    }

                    if (
                        message?.type ===
                        "getExecutionState"
                    ) {
                        this.postExecutionState(panel);
                        return;
                    }

                    if (
                        message?.type ===
                        "setPermissionMode"
                    ) {
                        const mode = this.parsePermissionMode(
                            message.mode
                        );

                        this.permissions.setMode(mode);

                        await vscode.workspace
                            .getConfiguration("localsatur.agent")
                            .update(
                                "permissionMode",
                                mode,
                                vscode.ConfigurationTarget.Global
                            );

                        /*
                         * Apply the new policy to proposals that are
                         * already waiting, so an existing task does
                         * not keep an obsolete approval card.
                         */
                        await this.toolManager
                            .applyEligiblePendingProposals();

                        this.postPermissionState(panel);
                        return;
                    }

                    if (
                        message?.type ===
                        "setSandbox"
                    ) {
                        const enabled =
                            message.enabled === true;

                        this.permissions.setSandbox(
                            enabled
                        );

                        await vscode.workspace
                            .getConfiguration("localsatur.agent")
                            .update(
                                "terminalSandbox",
                                enabled,
                                vscode.ConfigurationTarget.Global
                            );

                        this.postPermissionState(panel);
                        return;
                    }

                    if (
                        message?.type ===
                        "approvalResponse"
                    ) {
                        // Only the host can resolve a request it
                        // created; unknown or forged ids are ignored
                        // (PRD 5.2).
                        const id =
                            typeof message.id === "string"
                                ? message.id
                                : "";

                        if (!id) {
                            return;
                        }

                        this.permissions.resolve(
                            id,
                            message.decision === "approved"
                                ? "approved"
                                : "rejected",
                            message.approveForSession === true
                        );

                        return;
                    }

                } catch (error) {
                    const message =
                        error instanceof Error
                            ? error.message
                            : String(error);

                    panel.webview.postMessage({
                        type:
                            "error",

                        message
                    });
                }
            },
            undefined,
            this.context.subscriptions
        );

    this.context.subscriptions.push(
        messageDisposable
    );
}


}

// =============================================================
// REA STATUS LABELS
// =============================================================

function reaStateLabel(
    state: ReaStatus["state"]
): string {
    switch (state) {
        case "not-installed":
            return "Not Installed";
        case "runtime-unsupported":
            return "Runtime Unsupported";
        case "installing":
            return "Installing";
        case "starting":
            return "Starting";
        case "connected":
            return "Connected";
        case "disconnected":
            return "Disconnected";
        case "error":
            return "Error";
        default:
            return "Disabled";
    }
}

// =============================================================
// PHP STATUS LABELS
// =============================================================

function phpStateLabel(
    state: PhpStatus["state"]
): string {
    switch (state) {
        case "php-missing":
            return "PHP Not Found";
        case "starting":
            return "Starting";
        case "connected":
            return "Connected";
        case "disconnected":
            return "Disconnected";
        case "error":
            return "Error";
        default:
            return "Disabled";
    }
}

// =============================================================
// SHOW PROPOSAL DIFF
// =============================================================

async function showProposalDiff(
    toolManager: ToolManager,
    workspaceTools: WorkspaceTools,
    proposalId: string
): Promise<void> {
    const proposal =
        toolManager.getProposal(
            proposalId
        );

    if (!proposal) {
        vscode.window.showErrorMessage(
            "LocalSatur AI: Edit proposal not found or expired."
        );

        return;
    }

    // Warn when the file changed after the proposal was created.
    const state =
        await toolManager.getProposalState(
            proposalId
        );

    if (state?.stale) {
        const choice =
            await vscode.window.showWarningMessage(
                `LocalSatur AI: ${proposal.path} changed after this proposal was generated. ${state.reason ?? ""}`,
                "Review Anyway"
            );

        if (choice !== "Review Anyway") {
            return;
        }
    }

    if (proposal.operation === "rename") {
        await vscode.window.showInformationMessage(
            `LocalSatur AI will move ${proposal.path} to ${proposal.targetPath}. Approve the proposal to apply the move.`
        );

        return;
    }

    const absolutePath =
        await workspaceTools.getAbsolutePath(
            proposal.path
        );

    const fileUri =
        vscode.Uri.file(
            absolutePath
        );

    const exists =
        await workspaceTools.fileExists(
            proposal.path
        );

    let originalUri:
        vscode.Uri;

    if (exists) {
        originalUri =
            fileUri;
    } else {
        originalUri =
            vscode.Uri.from({
                scheme:
                    "localsatur-preview-empty",

                path:
                    absolutePath,

                query:
                    proposal.id
            });
    }

    const proposedUri =
        vscode.Uri.from({
            scheme:
                "localsatur-preview",

            path:
                absolutePath,

            query:
                proposal.id
        });

    await vscode.commands.executeCommand(
        "vscode.diff",
        originalUri,
        proposedUri,
        `LocalSatur AI: ${proposal.path}`,
        {
            preview:
                false
        }
    );
}
