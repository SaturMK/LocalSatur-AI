/**
 * LocalSatur AI webview UI.
 *
 * Implements the PRD v1.0 design system and application shell:
 * - Design tokens (PRD 5.2), app header and Ask/Plan/Agent navigation (7.1)
 * - Provider/model configuration bar with filtering and states (7.2)
 * - Ask workspace messages with Markdown-style code blocks and timestamps (7.3)
 * - Agent activity timeline with expandable details (7.5)
 * - Prompt composer with attachments, drag-and-drop and paste (7.7)
 * - Workspace file dashboard modal
 * - Empty and error states (11)
 *
 * The message contract with the extension host is unchanged.
 */
export function getChatHtml(
    nonce: string,
    markdownScriptUri: string
): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">

    <meta
        http-equiv="Content-Security-Policy"
        content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src data:;"
    >

    <meta
        name="viewport"
        content="width=device-width, initial-scale=1.0"
    >

    <title>LocalSatur AI</title>

    <style>
        /* =========================================
           DESIGN TOKENS (PRD 5.2, 3.7)
           VS Code theme variables keep the UI native
           in dark, light and high contrast themes.
           ========================================= */

        :root {
            --bg: var(--vscode-sideBar-background, var(--vscode-editor-background, #16161a));
            --card: var(--vscode-sideBar-background, var(--vscode-editor-background, #16161a));
            --surface: var(--vscode-input-background, #1f2026);
            --hover: var(--vscode-toolbar-hoverBackground, rgba(255, 255, 255, 0.08));

            --primary: var(--vscode-button-background, #0969da);
            --primary-hover: var(--vscode-button-hoverBackground, #1f77e6);
            --primary-fg: var(--vscode-button-foreground, #ffffff);

            --secondary-bg: var(--vscode-button-secondaryBackground, rgba(255, 255, 255, 0.06));
            --secondary-fg: var(--vscode-button-secondaryForeground, var(--text));
            --secondary-hover: var(--vscode-button-secondaryHoverBackground, rgba(255, 255, 255, 0.12));

            --text: var(--vscode-foreground, #c9d1d9);
            --muted: var(--vscode-descriptionForeground, #8b949e);
            --border: var(--vscode-panel-border, rgba(255, 255, 255, 0.08));

            --bright: var(--vscode-textLink-foreground, #388bfd);
            --link: var(--vscode-textLink-foreground, #58a6ff);
            --link-active: var(--vscode-textLink-activeForeground, #79c0ff);

            --success: var(--vscode-charts-green, #3fb950);
            --danger: var(--vscode-charts-red, #f85149);
            --warning: var(--vscode-charts-yellow, #d29922);
            --info: var(--vscode-charts-blue, #58a6ff);

            --input-bg: var(--vscode-input-background, #18181c);
            --input-fg: var(--vscode-input-foreground, var(--text));
            --input-border: var(--vscode-input-border, rgba(255, 255, 255, 0.14));

            --code-bg: var(--vscode-textCodeBlock-background, var(--vscode-editor-background, #121215));
            --mono: var(--vscode-editor-font-family, Consolas, "Cascadia Code", monospace);

            --shadow: var(--vscode-widget-shadow, rgba(0, 0, 0, 0.45));

            --radius-card: 8px;
            --radius-button: 6px;
            --radius-input: 6px;

            --space-1: 4px;
            --space-2: 8px;
            --space-3: 12px;
            --space-4: 16px;
            --space-5: 20px;

            --font: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif);
        }

        * {
            box-sizing: border-box;
        }

        body {
            margin: 0;
            padding: 0;

            background: var(--bg);
            color: var(--text);
            font-family: var(--font);
            font-size: 13px;
            line-height: 1.55;
        }

        button,
        input,
        select,
        textarea {
            font-family: inherit;
            font-size: inherit;
            color: inherit;
        }

        :focus-visible {
            outline: 2px solid var(--bright);
            outline-offset: 2px;
        }

        .hidden {
            display: none !important;
        }

        /* =========================================
           APP SHELL (PRD 7.1)
           ========================================= */

        .app {
            display: flex;
            flex-direction: column;

            height: 100vh;
            min-height: 0;
        }

        .header {
            position: relative;
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 8px 10px;

            padding: 10px 14px;

            border-bottom: 1px solid var(--border);
            background: var(--card);
        }

        .brand {
            display: flex;
            align-items: center;
            gap: 9px;

            flex: 0 1 auto;
            min-width: 0;
        }

        .brand > div:last-child {
            min-width: 0;
        }

        .brand-mark {
            width: 28px;
            height: 28px;
            flex: 0 0 auto;

            display: flex;
            align-items: center;
            justify-content: center;

            border-radius: 6px;
            background: var(--primary);

            color: var(--primary-fg);
            font-size: 15px;
            font-weight: 700;
            line-height: 1;
        }

        .brand-name {
            font-size: 13.5px;
            font-weight: 600;
            color: var(--text);
            line-height: 1.2;
            white-space: nowrap;
        }

        .brand-subtitle {
            font-size: 10.5px;
            line-height: 1.25;
            color: var(--muted);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            max-width: 150px;
        }

        .brand-subtitle.has-project {
            color: var(--bright);
            font-weight: 500;
        }

        /* =========================================
           STATUS PILL (PRD 5.1)
           ========================================= */

        .status {
            display: inline-flex;
            align-items: center;
            gap: 6px;

            padding: 3px 10px;

            border: 1px solid var(--border);
            border-radius: 999px;
            background: var(--surface);

            color: var(--text);
            font-size: 11px;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            max-width: 200px;
            min-width: 0;
            flex: 0 1 auto;
        }

        .status::before {
            content: "";
            width: 7px;
            height: 7px;
            flex: 0 0 auto;

            border-radius: 50%;
            background: var(--muted);
        }

        .status.ok::before {
            background: var(--success);
        }

        .status.busy::before {
            background: #388bfd;
            box-shadow: 0 0 6px rgba(56, 139, 253, 0.8);
        }

        .status.warn::before {
            background: var(--warning);
        }

        .status.error::before {
            background: var(--danger);
        }

        .header-actions {
            display: flex;
            align-items: center;
            gap: 8px;
            margin-left: auto;
        }

        #sessions-button,
        #changed-files-button,
        #new-chat {
            background: transparent;
            border: 0;
            padding: 4px 10px;
            color: var(--muted);
            font-size: 13px;
            font-weight: 500;
            cursor: pointer;
            border-radius: 6px;
            transition: color 0.15s, background-color 0.15s;
        }

        #sessions-button:hover,
        #changed-files-button:hover,
        #new-chat:hover {
            color: var(--text);
            background: var(--hover);
        }

        #sessions-button:focus-visible,
        #changed-files-button:focus-visible,
        #new-chat:focus-visible {
            outline: 1px solid var(--vscode-focusBorder, var(--bright));
            outline-offset: 2px;
        }

        /* =========================================
           MODE NAVIGATION (PRD 7.1, FR-002)
           ========================================= */

        .mode-nav {
            display: flex;
            gap: 4px;
            align-items: flex-end;

            padding: 6px 14px 0;
            border-bottom: 1px solid var(--border);
            background: var(--card);
        }

        .mode-tab {
            padding: 6px 14px 7px;

            border: 1px solid transparent;
            border-bottom: 0;
            border-radius: 6px 6px 0 0;
            background: transparent;

            color: var(--muted);
            font-size: 12.5px;
            font-weight: 500;

            cursor: pointer;
            transition: color 0.15s, background-color 0.15s;
            position: relative;
            margin-bottom: -1px;
        }

        .mode-tab:hover {
            color: var(--text);
            background: var(--hover);
        }

        .mode-tab.active {
            color: var(--text);
            background: var(--bg);
            border-color: var(--border);
            border-top: 2px solid var(--bright);
            border-bottom: 1px solid var(--bg);
            font-weight: 600;
            box-shadow: 0 0 10px color-mix(in srgb, var(--bright) 14%, transparent);
        }

        /* Hidden state holder for the authoritative mode value. */
        .visually-hidden {
            position: absolute;

            width: 1px;
            height: 1px;

            overflow: hidden;

            clip: rect(0 0 0 0);
            clip-path: inset(50%);

            border: 0;
            margin: -1px;
            padding: 0;

            white-space: nowrap;
        }

        /* =========================================
           AGENT PERMISSIONS (PRD Scope B, 4.2)
           ========================================= */

        .permissions-wrap {
            position: relative;
            margin-left: auto;
            align-self: center;
            padding-bottom: 6px;
        }

        .permissions-button {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 4px 9px;
            border: 1px solid var(--border);
            border-radius: 6px;
            background: transparent;
            color: var(--muted);
            font-size: 12px;
            cursor: pointer;
        }

        .permissions-button:hover {
            color: var(--text);
            background: rgba(255, 255, 255, 0.03);
        }

        .permissions-dot {
            width: 7px;
            height: 7px;
            border-radius: 50%;
            background: var(--warning);
            flex: 0 0 auto;
        }

        .permissions-dot.allow-all {
            background: var(--danger);
        }

        .permissions-dot.assisted {
            background: var(--success);
        }

        .permissions-menu {
            position: absolute;
            right: 0;
            top: calc(100% + 6px);
            z-index: 60;
            min-width: 240px;
            padding: 6px;
            border: 1px solid var(--border);
            border-radius: 8px;
            background: var(--card);
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
        }

        .permissions-menu.hidden {
            display: none;
        }

        /* =========================================
           QUICK SETTINGS (PRD R9)
           ========================================= */

        .quick-settings-wrap {
            position: relative;
            flex: 0 0 auto;
        }

        #quick-settings-button {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 28px;
            height: 28px;
            padding: 0;
            border: 1px solid var(--border);
            border-radius: 6px;
            background: transparent;
            color: var(--muted);
            font-size: 14px;
            cursor: pointer;
            transition: color 0.15s, background-color 0.15s;
        }

        #quick-settings-button:hover,
        #quick-settings-button[aria-expanded="true"] {
            color: var(--text);
            background: var(--hover);
        }

        .quick-settings-menu {
            position: absolute;
            right: 0;
            bottom: calc(100% + 8px);
            z-index: 60;
            width: min(220px, calc(100vw - 32px));
            min-width: 0;
            padding: 6px;
            border: 1px solid var(--border);
            border-radius: 8px;
            background: var(--card);
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
        }

        .quick-settings-menu.hidden {
            display: none;
        }

        .quick-settings-section-label {
            padding: 6px 8px 3px;
            font-size: 11px;
            font-weight: 600;
            letter-spacing: 0.04em;
            text-transform: uppercase;
            color: var(--muted);
        }

        .quick-settings-item {
            display: flex;
            align-items: center;
            gap: 8px;
            width: 100%;
            min-height: 34px;
            padding: 6px 8px;
            border: 1px solid transparent;
            border-radius: 6px;
            background: transparent;
            color: var(--text);
            font-size: 13px;
            text-align: left;
            cursor: pointer;
        }

        .quick-settings-item:hover {
            background: var(--hover);
        }

        .quick-settings-item .qs-label {
            flex: 1;
        }

        .quick-settings-item .qs-icon {
            width: 18px;
            text-align: center;
        }

        .quick-settings-item .qs-arrow {
            color: var(--muted);
            font-size: 17px;
            line-height: 1;
        }

        .quick-settings-divider {
            height: 1px;
            background: var(--border);
            margin: 6px 0;
        }

        .permissions-section-label {
            padding: 6px 8px 3px;
            font-size: 10.5px;
            font-weight: 600;
            letter-spacing: 0.04em;
            text-transform: uppercase;
            color: var(--muted);
        }

        .permissions-item {
            display: flex;
            align-items: center;
            gap: 8px;
            width: 100%;
            padding: 6px 8px;
            border: 0;
            border-radius: 6px;
            background: transparent;
            color: var(--text);
            font-size: 12.5px;
            text-align: left;
            cursor: pointer;
        }

        .permissions-item:hover {
            background: rgba(255, 255, 255, 0.05);
        }

        .permissions-item.active {
            color: var(--primary-fg);
            background: color-mix(in srgb, var(--primary) 45%, transparent);
        }

        .permissions-item .check {
            margin-left: auto;
            color: inherit;
            visibility: hidden;
        }

        .permissions-item.active .check {
            visibility: visible;
        }

        .permissions-divider {
            height: 1px;
            margin: 6px 4px;
            background: var(--border);
        }

        .sandbox-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding: 6px 8px;
        }

        .sandbox-label {
            font-size: 12.5px;
            color: var(--text);
        }

        .sandbox-note {
            padding: 4px 8px 6px;
            font-size: 11px;
            color: var(--muted);
            line-height: 1.45;
        }

        .sandbox-toggle {
            position: relative;
            width: 30px;
            height: 16px;
            flex: 0 0 auto;
        }

        .sandbox-toggle input {
            position: absolute;
            opacity: 0;
            width: 100%;
            height: 100%;
            margin: 0;
            cursor: pointer;
            z-index: 1;
        }

        .sandbox-toggle .track {
            position: absolute;
            inset: 0;
            border-radius: 999px;
            background: var(--border);
            transition: background 0.15s;
        }

        .sandbox-toggle .thumb {
            position: absolute;
            top: 2px;
            left: 2px;
            width: 12px;
            height: 12px;
            border-radius: 50%;
            background: var(--muted);
            transition: transform 0.15s, background 0.15s;
        }

        .sandbox-toggle input:checked ~ .track {
            background: var(--primary);
        }

        .sandbox-toggle input:checked ~ .thumb {
            transform: translateX(14px);
            background: #ffffff;
        }

        .permissions-learn-more {
            display: block;
            width: 100%;
            padding: 5px 8px;
            border: 0;
            background: transparent;
            color: var(--bright);
            font-size: 12px;
            text-align: left;
            cursor: pointer;
        }

        .permissions-learn-more:hover {
            text-decoration: underline;
        }

        /* =========================================
           APPROVAL CARDS (PRD 5.1)
           ========================================= */

        .approval-card {
            margin: 10px 0;
            border: 1px solid color-mix(in srgb, var(--warning) 40%, transparent);
            border-radius: 8px;
            background: color-mix(in srgb, var(--warning) 6%, transparent);
            overflow: hidden;
        }

        .approval-head {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 8px 12px;
            font-size: 12.5px;
            font-weight: 600;
            color: var(--text);
            border-bottom: 1px solid var(--border);
        }

        .approval-risk {
            font-size: 10.5px;
            font-weight: 600;
            letter-spacing: 0.04em;
            text-transform: uppercase;
            padding: 2px 7px;
            border-radius: 999px;
        }

        .approval-risk.low {
            color: var(--success);
            background: color-mix(in srgb, var(--success) 14%, transparent);
        }

        .approval-risk.medium {
            color: var(--warning);
            background: color-mix(in srgb, var(--warning) 14%, transparent);
        }

        .approval-risk.high {
            color: var(--danger);
            background: color-mix(in srgb, var(--danger) 14%, transparent);
        }

        .approval-body {
            padding: 8px 12px;
            font-size: 12.5px;
            color: var(--text);
            line-height: 1.5;
        }

        .approval-field {
            margin: 3px 0;
            overflow-wrap: anywhere;
        }

        .approval-field .label {
            color: var(--muted);
            font-size: 11px;
        }

        .approval-field code {
            font-family: var(--vscode-editor-font-family, monospace);
            font-size: 11.5px;
            background: rgba(255, 255, 255, 0.06);
            padding: 1px 5px;
            border-radius: 4px;
        }

        .approval-actions {
            display: flex;
            gap: 8px;
            padding: 8px 12px;
            flex-wrap: wrap;
        }

        .approval-actions button {
            padding: 5px 12px;
            border-radius: 6px;
            border: 1px solid var(--border);
            background: transparent;
            color: var(--text);
            font-size: 12.5px;
            cursor: pointer;
        }

        .approval-actions button:hover {
            background: rgba(255, 255, 255, 0.05);
        }

        .approval-actions button.approve {
            background: var(--primary);
            border-color: var(--primary);
            color: var(--primary-fg);
        }

        .approval-actions button.approve:hover {
            background: var(--primary-hover);
        }

        .approval-actions button.danger {
            color: var(--danger);
            border-color: color-mix(in srgb, var(--danger) 45%, transparent);
        }

        .approval-actions button.danger:hover {
            background: color-mix(in srgb, var(--danger) 12%, transparent);
        }

        /* =========================================
           CONFIG BAR (PRD 7.2, FR-003..005)
           ========================================= */

        .config-bar {
            position: relative;

            display: flex;
            flex-direction: column;
            gap: 6px;

            padding: 8px 14px;

            border-bottom: 1px solid var(--border);
            background: var(--bg);
        }

        .config-row {
            display: flex;
            align-items: center;
            gap: 8px;
            flex-wrap: wrap;
        }

        .model-capabilities {
            display: inline-flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 4px;
            min-width: 0;
        }

        .capability-badge {
            display: inline-flex;
            align-items: center;

            padding: 1px 6px;

            border: 1px solid var(--border);
            border-radius: 999px;
            background: transparent;

            color: var(--muted);
            font-size: 10px;
            font-weight: 500;
            line-height: 1.5;
            white-space: nowrap;

            cursor: default;
            user-select: none;
        }

        .capability-badge.supported {
            color: var(--text);
            border-color: color-mix(in srgb, var(--bright) 45%, transparent);
            background: color-mix(in srgb, var(--bright) 10%, transparent);
        }

        .capability-badge.unsupported {
            color: var(--muted);
            border-color: color-mix(in srgb, var(--muted) 40%, transparent);
        }

        .capability-badge.unknown,
        .capability-badge.loading {
            color: var(--muted);
            border-style: dashed;
        }

        .config-field {
            display: flex;
            align-items: center;
            gap: 6px;

            flex: 1 1 130px;
            min-width: 110px;
        }

        .config-field label {
            font-size: 11px;
            color: var(--muted);
            white-space: nowrap;
            font-weight: 500;
        }

        select {
            flex: 1 1 auto;
            min-width: 0;

            padding: 4px 22px 4px 8px;

            border: 1px solid var(--input-border);
            border-radius: var(--radius-input);
            background: var(--input-bg);
            color: var(--input-fg);
            font-size: 11.5px;

            cursor: pointer;
            appearance: none;
            background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 24 24' fill='none' stroke='%238b949e' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E");
            background-repeat: no-repeat;
            background-position: right 6px center;
            background-size: 9px;
            text-overflow: ellipsis;
            white-space: nowrap;
            overflow: hidden;
        }

        select:disabled {
            opacity: 0.5;
            cursor: default;
        }

        select option {
            background: var(--input-bg);
            color: var(--input-fg);
        }

        #refresh-models {
            background: transparent;
            border: 0;
            color: var(--muted);
            padding: 4px 6px;
            font-size: 13px;
            line-height: 1;
            cursor: pointer;
            border-radius: 4px;
            flex-shrink: 0;
            transition: color 0.15s, background-color 0.15s;
        }

        #refresh-models:hover {
            color: var(--text);
            background: var(--hover);
        }

        #api-key-button {
            background: transparent;
            border: 0;
            color: var(--muted);
            padding: 4px 6px;
            font-size: 11.5px;
            font-weight: 500;
            cursor: pointer;
            white-space: nowrap;
            border-radius: 4px;
            flex-shrink: 0;
            transition: color 0.15s, background-color 0.15s;
        }

        #api-key-button:hover {
            color: var(--text);
            background: var(--hover);
        }

        /* =========================================
           PROVIDER CREDENTIALS DIRECTORY
           ========================================= */

        .provider-directory {
            position: fixed;
            inset: 0;
            z-index: 60;

            display: flex;
            flex-direction: column;
            gap: 8px;

            padding: 10px 12px 12px;

            background: var(--bg);
            color: var(--text);
        }

        .provider-directory-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
        }

        .provider-directory-title {
            font-size: 13px;
            font-weight: 600;
        }

        #provider-directory-close {
            border: 0;
            background: transparent;
            color: var(--muted);
            font-size: 18px;
            line-height: 1;
            cursor: pointer;
            padding: 2px 6px;
            border-radius: 4px;
        }

        #provider-directory-close:hover {
            color: #ffffff;
            background: var(--hover);
        }

        #provider-search {
            width: 100%;
            box-sizing: border-box;

            padding: 6px 8px;

            border: 1px solid var(--input-border);
            border-radius: var(--radius-input);
            background: var(--input-bg);
            color: var(--input-fg);
            font-size: 11.5px;
        }

        #provider-search:focus {
            outline: 1px solid var(--vscode-focusBorder, var(--bright));
            outline-offset: -1px;
        }

        .provider-categories {
            display: flex;
            flex-wrap: wrap;
            gap: 5px;
        }

        .provider-category {
            padding: 2px 8px;

            border: 1px solid rgba(255, 255, 255, 0.14);
            border-radius: 999px;
            background: transparent;
            color: var(--muted);
            font-size: 10.5px;
            cursor: pointer;
        }

        .provider-category:hover {
            color: #ffffff;
            background: var(--hover);
        }

        .provider-category.active {
            border-color: var(--primary);
            background: var(--primary);
            color: var(--primary-fg);
        }

        .provider-list {
            flex: 1 1 auto;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 3px;
            padding-right: 2px;
        }

        .provider-item {
            display: flex;
            align-items: center;
            gap: 8px;
            width: 100%;
            box-sizing: border-box;

            padding: 6px;

            border: 1px solid transparent;
            border-radius: 6px;
            background: transparent;
            color: var(--text);
            text-align: left;
            cursor: pointer;
        }

        .provider-item:hover {
            background: var(--hover);
        }

        .provider-item.active-provider {
            border-color: rgba(88, 166, 255, 0.45);
        }

        .provider-logo {
            display: flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;

            width: 26px;
            height: 26px;

            border-radius: 6px;
            background: #24262d;
            color: #dbeafe;
            font-size: 10px;
            font-weight: 700;
            letter-spacing: 0.3px;
        }

        .provider-item-body {
            flex: 1;
            min-width: 0;
        }

        .provider-item-name {
            display: flex;
            align-items: center;
            gap: 6px;
            font-size: 11.5px;
            font-weight: 600;
        }

        .provider-item-identifier {
            font-size: 10px;
            color: var(--muted);
        }

        .provider-item-description {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            font-size: 10.5px;
            color: var(--muted);
        }

        .provider-status {
            flex-shrink: 0;
            padding: 1px 6px;

            border: 1px solid rgba(255, 255, 255, 0.16);
            border-radius: 999px;
            color: var(--muted);
            font-size: 9px;
            white-space: nowrap;
        }

        .provider-status.configured {
            border-color: rgba(63, 185, 80, 0.45);
            background: rgba(63, 185, 80, 0.1);
            color: var(--success);
        }

        .provider-status.unavailable {
            border-color: rgba(248, 81, 73, 0.4);
            color: var(--danger);
        }

        .provider-empty {
            padding: 12px 4px;
            color: var(--muted);
            font-size: 11px;
        }

        .provider-form {
            flex: 1 1 auto;
            overflow-y: auto;

            display: flex;
            flex-direction: column;
            gap: 7px;
        }

        .provider-form-head {
            display: flex;
            align-items: center;
            gap: 8px;
        }

        #provider-form-back {
            flex-shrink: 0;

            padding: 2px 7px;

            border: 1px solid rgba(255, 255, 255, 0.14);
            border-radius: 4px;
            background: transparent;
            color: var(--muted);
            font-size: 13px;
            cursor: pointer;
        }

        #provider-form-back:hover {
            color: #ffffff;
            background: var(--hover);
        }

        .provider-form-name {
            font-size: 12.5px;
            font-weight: 600;
        }

        .provider-form-description {
            font-size: 10.5px;
            color: var(--muted);
            line-height: 1.45;
        }

        .provider-field-label {
            margin-top: 2px;
            font-size: 10.5px;
            font-weight: 600;
            color: var(--muted);
        }

        .provider-input {
            width: 100%;
            box-sizing: border-box;

            padding: 5px 8px;

            border: 1px solid var(--input-border);
            border-radius: var(--radius-input);
            background: var(--input-bg);
            color: var(--input-fg);
            font-size: 11.5px;
        }

        .provider-input:focus {
            outline: 1px solid var(--vscode-focusBorder, var(--bright));
            outline-offset: -1px;
        }

        .provider-key-row {
            display: flex;
            gap: 5px;
        }

        .provider-key-row .provider-input {
            flex: 1;
            min-width: 0;
        }

        #provider-key-toggle {
            flex-shrink: 0;

            padding: 4px 8px;

            border: 1px solid rgba(255, 255, 255, 0.14);
            border-radius: var(--radius-input);
            background: transparent;
            color: var(--muted);
            font-size: 10.5px;
            cursor: pointer;
        }

        #provider-key-toggle:hover {
            color: #ffffff;
            background: var(--hover);
        }

        .provider-hint {
            font-size: 10px;
            color: var(--muted);
            line-height: 1.4;
        }

        .provider-actions {
            display: flex;
            flex-wrap: wrap;
            gap: 5px;
            margin-top: 2px;
        }

        .provider-actions button {
            padding: 4px 9px;
            font-size: 10.5px;
        }

        #provider-test {
            display: inline-flex;
            align-items: center;
            gap: 5px;
        }

        #provider-test[aria-busy="true"] {
            cursor: progress;
        }

        .provider-spinner {
            display: inline-block;
            width: 9px;
            height: 9px;
            box-sizing: border-box;

            border: 2px solid currentColor;
            border-right-color: transparent;
            border-radius: 50%;

            animation: provider-spin 0.7s linear infinite;
        }

        @keyframes provider-spin {
            to {
                transform: rotate(360deg);
            }
        }

        @media (prefers-reduced-motion: reduce) {
            .provider-spinner {
                animation-duration: 1.8s;
            }
        }

        .provider-message {
            min-height: 1.2em;
            font-size: 10.5px;
            line-height: 1.45;
            color: var(--muted);
            white-space: pre-wrap;
        }

        .provider-message.ok {
            color: var(--success);
        }

        .provider-message.error {
            color: var(--danger);
        }

        .provider-docs {
            font-size: 10px;
            color: var(--link);
            text-decoration: none;
        }

        .provider-docs:hover {
            text-decoration: underline;
        }

        .confirm-dialog {
            position: fixed;
            inset: 0;
            z-index: 80;

            display: flex;
            align-items: center;
            justify-content: center;

            padding: 18px;

            background: rgba(0, 0, 0, 0.58);
        }

        .confirm-card {
            display: flex;
            flex-direction: column;
            gap: 9px;
            width: min(330px, 100%);
            box-sizing: border-box;

            padding: 14px;

            border: 1px solid rgba(255, 255, 255, 0.16);
            border-radius: 8px;
            background: var(--bg);
            color: var(--text);
            box-shadow: 0 16px 40px rgba(0, 0, 0, 0.42);
        }

        .confirm-title {
            margin: 0;
            font-size: 13px;
            font-weight: 600;
        }

        .confirm-message {
            margin: 0;
            color: var(--muted);
            font-size: 11px;
            line-height: 1.5;
        }

        .confirm-field {
            display: flex;
            flex-direction: column;
            gap: 5px;
        }

        .confirm-label {
            font-size: 10.5px;
            font-weight: 600;
            color: var(--muted);
        }

        .confirm-actions {
            display: flex;
            justify-content: flex-end;
            gap: 6px;
            margin-top: 2px;
        }

        .confirm-actions button {
            padding: 5px 11px;
            font-size: 11px;
        }

        .provider-actions button.danger {
            margin-left: auto;
        }

        /* =========================================
           INTEGRATIONS (REA)
           ========================================= */

        .config-bar {
            position: relative;
        }

        #integrations-button {
            display: inline-flex;
            align-items: center;
            gap: 6px;

            padding: 4px 10px;

            border: 1px solid rgba(255, 255, 255, 0.14);
            border-radius: 999px;
            background: rgba(255, 255, 255, 0.04);

            color: var(--text);
            font-size: 11.5px;
            font-weight: 500;
            line-height: 1.4;
            white-space: nowrap;
            flex-shrink: 0;

            transition: color 0.15s, background-color 0.15s, border-color 0.15s;
        }

        #integrations-button:hover,
        #integrations-button[aria-expanded="true"] {
            color: #ffffff;
            background: rgba(255, 255, 255, 0.08);
            border-color: rgba(56, 139, 253, 0.55);
        }

        #integrations-button svg {
            width: 13px;
            height: 13px;
            flex: 0 0 auto;
        }

        .integration-dot {
            width: 7px;
            height: 7px;
            flex: 0 0 auto;

            border-radius: 50%;
            background: var(--muted);
        }

        .integration-dot.connected {
            background: var(--success);
            box-shadow: 0 0 6px rgba(63, 185, 80, 0.65);
        }

        .integration-dot.pending {
            background: var(--warning);
        }

        .integration-dot.error {
            background: var(--danger);
        }

        .integrations-popover {
            position: absolute;
            top: calc(100% + 6px);
            right: 8px;
            z-index: 30;

            width: min(360px, calc(100vw - 20px));
            max-height: min(70vh, 560px);
            overflow-y: auto;

            padding: 14px;

            border: 1px solid rgba(255, 255, 255, 0.14);
            border-radius: 10px;
            background: var(--vscode-dropdown-background, #1f2026);
            box-shadow: 0 10px 30px var(--shadow);
        }

        .integrations-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
        }

        .integrations-title {
            font-size: 14px;
            font-weight: 600;
            color: #f0f6fc;
        }

        #integrations-close {
            padding: 0 6px;

            border: 0;
            background: transparent;

            color: var(--muted);
            font-size: 18px;
            line-height: 1;
            cursor: pointer;
        }

        #integrations-close:hover {
            color: #ffffff;
            background: transparent;
        }

        .integrations-subtitle {
            margin: 4px 0 12px;

            color: var(--muted);
            font-size: 11.5px;
            line-height: 1.45;
        }

        .integration-card {
            padding: 12px;

            border: 1px solid color-mix(in srgb, var(--primary) 45%, var(--border));
            border-radius: var(--radius-card);
            background: color-mix(in srgb, var(--primary) 5%, transparent);
        }

        .integration-card + .integration-card {
            margin-top: 10px;
        }

        .integration-card-head {
            display: flex;
            align-items: flex-start;
            gap: 10px;
        }

        .integration-icon {
            width: 34px;
            height: 34px;
            flex: 0 0 auto;

            display: flex;
            align-items: center;
            justify-content: center;

            border-radius: 8px;
            background: color-mix(in srgb, var(--primary) 22%, transparent);
            color: #c9d1f5;
        }

        .integration-icon svg {
            width: 18px;
            height: 18px;
        }

        .integration-heading {
            flex: 1;
            min-width: 0;
        }

        .integration-name {
            font-size: 12.5px;
            font-weight: 600;
            line-height: 1.35;
            color: #f0f6fc;
        }

        .integration-meta {
            margin-top: 2px;

            color: var(--muted);
            font-family: var(--mono);
            font-size: 10.5px;
        }

        .integration-description {
            margin: 8px 0 10px;

            color: var(--muted);
            font-size: 11.5px;
            line-height: 1.45;
        }

        .integration-badges {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
            margin-bottom: 10px;
        }

        .badge {
            display: inline-flex;
            align-items: center;
            gap: 4px;

            padding: 2px 8px;

            border: 1px solid rgba(255, 255, 255, 0.13);
            border-radius: 999px;

            background: rgba(255, 255, 255, 0.05);
            color: var(--muted);
            font-size: 10.5px;
            white-space: nowrap;
        }

        .badge.ok {
            border-color: color-mix(in srgb, var(--success) 45%, transparent);
            background: color-mix(in srgb, var(--success) 12%, transparent);
            color: var(--success);
        }

        .badge.warn {
            border-color: color-mix(in srgb, var(--warning) 45%, transparent);
            background: color-mix(in srgb, var(--warning) 12%, transparent);
            color: var(--warning);
        }

        .badge.error {
            border-color: color-mix(in srgb, var(--danger) 45%, transparent);
            background: color-mix(in srgb, var(--danger) 12%, transparent);
            color: var(--danger);
        }

        .badge.info {
            border-color: color-mix(in srgb, var(--info) 45%, transparent);
            background: color-mix(in srgb, var(--info) 12%, transparent);
            color: var(--info);
        }

        .integration-error {
            margin-bottom: 10px;
            padding: 7px 9px;

            border: 1px solid color-mix(in srgb, var(--danger) 38%, transparent);
            border-radius: 6px;
            background: color-mix(in srgb, var(--danger) 8%, transparent);

            color: var(--danger);
            font-size: 11px;
            line-height: 1.4;
            overflow-wrap: anywhere;
        }

        .integration-note {
            margin-bottom: 10px;
            padding: 7px 9px;

            border: 1px solid color-mix(in srgb, var(--warning) 35%, transparent);
            border-radius: 6px;
            background: color-mix(in srgb, var(--warning) 8%, transparent);

            color: var(--warning);
            font-size: 11px;
            line-height: 1.4;
        }

        .integration-option {
            display: flex;
            align-items: center;
            gap: 7px;

            margin-bottom: 10px;

            color: var(--text);
            font-size: 11.5px;
            cursor: pointer;
        }

        .integration-option input {
            accent-color: var(--primary);
        }

        .integration-option.unavailable {
            opacity: 0.55;
            cursor: default;
        }

        .integration-option input:disabled {
            cursor: not-allowed;
        }

        .integration-actions {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
        }

        .integration-actions button {
            padding: 5px 10px;
            font-size: 11.5px;
        }

        .integrations-section-title {
            margin: 14px 0 6px;

            color: var(--muted);
            font-size: 10.5px;
            font-weight: 600;
            letter-spacing: 0.04em;
            text-transform: uppercase;
        }

        .integration-row {
            display: flex;
            align-items: center;
            gap: 10px;

            width: 100%;
            padding: 9px 8px;

            border: 0;
            border-radius: 6px;
            background: transparent;

            color: var(--text);
            text-align: left;
            cursor: pointer;
        }

        .integration-row:hover {
            background: var(--hover);
        }

        .integration-row-icon {
            width: 26px;
            height: 26px;
            flex: 0 0 auto;

            display: flex;
            align-items: center;
            justify-content: center;

            border-radius: 6px;
            background: rgba(255, 255, 255, 0.06);
            color: var(--muted);
        }

        .integration-row-icon svg {
            width: 14px;
            height: 14px;
        }

        .integration-row-text {
            flex: 1;
            min-width: 0;
        }

        .integration-row-title {
            display: block;
            font-size: 12px;
            font-weight: 600;
        }

        .integration-row-subtitle {
            display: block;
            color: var(--muted);
            font-size: 10.5px;
        }

        .integration-row-status {
            color: var(--muted);
            font-size: 10.5px;
            white-space: nowrap;
        }

        /* Toggle switch */

        .switch {
            position: relative;
            display: inline-flex;
            flex: 0 0 auto;

            width: 34px;
            height: 18px;

            cursor: pointer;
        }

        .switch input {
            position: absolute;
            opacity: 0;
            width: 0;
            height: 0;
        }

        .switch-track {
            width: 100%;
            height: 100%;

            border-radius: 999px;
            background: rgba(255, 255, 255, 0.16);
            border: 1px solid rgba(255, 255, 255, 0.16);

            transition: background-color 0.15s, border-color 0.15s;
        }

        .switch-track::after {
            content: "";

            position: absolute;
            top: 3px;
            left: 3px;

            width: 12px;
            height: 12px;

            border-radius: 50%;
            background: #d0d7de;

            transition: transform 0.15s, background-color 0.15s;
        }

        .switch input:checked + .switch-track {
            background: var(--primary);
            border-color: var(--primary);
        }

        .switch input:checked + .switch-track::after {
            background: #ffffff;
            transform: translateX(16px);
        }

        .switch input:disabled + .switch-track {
            opacity: 0.45;
            cursor: default;
        }

        @media (max-width: 420px) {
            #integrations-button .integration-label {
                display: none;
            }
        }

        /* =========================================
           BUTTONS (PRD 5.3)
           ========================================= */

        button {
            padding: 6px 13px;

            border: 1px solid transparent;
            border-radius: var(--radius-button);
            background: var(--secondary-bg);

            color: var(--secondary-fg);
            font-size: 12.5px;

            cursor: pointer;
        }

        button:hover {
            background: var(--secondary-hover);
        }

        button:disabled {
            opacity: 0.45;
            cursor: default;
        }

        button.primary {
            background: var(--primary);
            color: var(--primary-fg);
        }

        button.primary:hover:not(:disabled) {
            background: var(--primary-hover);
        }

        button.danger {
            background: color-mix(in srgb, var(--danger) 14%, transparent);
            color: var(--danger);
            border: 1px solid color-mix(in srgb, var(--danger) 40%, transparent);
        }

        button.danger:hover:not(:disabled) {
            background: color-mix(in srgb, var(--danger) 24%, transparent);
        }

        button.icon {
            padding: 6px 10px;
        }

        /* =========================================
           MESSAGES (PRD 7.3, FR-008, 3.3, 3.4)
           ========================================= */

        .messages {
            flex: 1;
            min-height: 0;

            overflow-y: auto;
            padding: 16px 18px;
            background: var(--bg);
        }

        .message {
            margin-bottom: 16px;
            padding: 0;

            background: transparent;

            overflow-wrap: anywhere;
        }

        .message.user {
            max-width: 90%;

            margin-left: auto;
            margin-right: 0;
            padding: 10px 14px;

            border: 1px solid rgba(255, 255, 255, 0.1);
            border-radius: 8px;
            background: rgba(255, 255, 255, 0.04);
        }

        .message.assistant {
            max-width: 100%;
            margin-right: auto;
        }

        .message.error {
            max-width: 100%;
            margin-right: auto;
            padding: var(--space-2) var(--space-3);

            border: 1px solid color-mix(in srgb, var(--danger) 45%, transparent);
            border-radius: var(--radius-card);
            background: color-mix(in srgb, var(--danger) 8%, transparent);
        }

        .message-head {
            display: flex;
            align-items: baseline;
            gap: var(--space-2);

            margin-bottom: 4px;
        }

        .message-role {
            font-size: 10px;
            font-weight: 700;
            letter-spacing: 0.06em;
            text-transform: uppercase;
            color: var(--text);
        }

        .message.user .message-role {
            color: var(--muted);
        }

        .message.assistant .message-role {
            color: var(--bright);
        }

        .message.error .message-role {
            color: var(--danger);
        }

        .message-time {
            font-size: 10px;
            color: var(--muted);
        }

        .message.user .message-body,
        .message.error .message-body {
            white-space: pre-wrap;
        }

        /* =========================================
           MESSAGE ACTIONS (PRD 3.4)
           ========================================= */

        .message-actions {
            display: flex;
            align-items: center;
            gap: 2px;

            margin-top: var(--space-1);
            margin-bottom: var(--space-1);

            opacity: 0.55;
        }

        .message-actions:hover,
        .message-actions:focus-within {
            opacity: 1;
        }

        .message-actions button {
            display: inline-flex;
            align-items: center;
            gap: 4px;

            padding: 3px 8px;

            border: 0;
            border-radius: 6px;
            background: transparent;

            color: var(--muted);
            font-size: 11px;

            cursor: pointer;
        }

        .message-actions button:hover {
            background: var(--hover);
            color: var(--text);
        }

        .message-actions button.selected {
            color: var(--primary);
            background: color-mix(in srgb, var(--primary) 12%, transparent);
        }

        .welcome {
            max-width: 100%;

            padding: var(--space-3) var(--space-4);

            border: 1px dashed var(--border);
            border-radius: var(--radius-card);
            background: transparent;
        }

        .welcome-title {
            font-size: 15px;
            font-weight: 700;
            margin-bottom: 6px;
        }

        .welcome-text {
            color: var(--muted);
            white-space: pre-wrap;
            margin-bottom: var(--space-3);
        }

        .welcome-actions {
            display: flex;
            gap: var(--space-2);
            flex-wrap: wrap;
        }

        /* =========================================
           CODE BLOCKS (PRD 3.2)
           ========================================= */

        .code-block {
            margin: var(--space-2) 0;

            border: 1px solid var(--border);
            border-radius: var(--radius-button);
            background: var(--code-bg);

            overflow: hidden;
        }

        .code-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: var(--space-2);

            padding: 4px 10px;

            border-bottom: 1px solid var(--border);
        }

        .code-lang {
            font-size: 10px;
            font-weight: 600;
            letter-spacing: 0.04em;
            text-transform: uppercase;
            color: var(--muted);
            white-space: nowrap;
        }

        .copy-code {
            padding: 2px 9px;

            border: 0;
            border-radius: 6px;
            background: transparent;

            color: var(--muted);
            font-size: 11px;

            cursor: pointer;
        }

        .copy-code:hover {
            background: var(--hover);
            color: var(--text);
        }

        .code-block pre {
            margin: 0;
            padding: var(--space-2) var(--space-3);

            overflow-x: auto;
        }

        .code-block code {
            font-family: var(--mono);
            font-size: 12.5px;
            line-height: 1.5;
            white-space: pre;
        }

        /* Line numbers (PRD 3.2), CSS counters so copied text
           stays clean. */

        .code-block code .code-line::before {
            counter-increment: code-line;

            content: counter(code-line);

            display: inline-block;

            width: 2.2em;
            margin-right: 1em;

            color: var(--vscode-editorLineNumber-foreground, var(--muted));
            text-align: right;
            user-select: none;
        }

        .code-block code.numbered {
            counter-reset: code-line;
        }

        /* Syntax token colours, from VS Code theme variables where
           available with static fallbacks (PRD 3.7). */

        .code-block .tok-kw { color: var(--vscode-symbolIcon-keywordForeground, #C586C0); }
        .code-block .tok-str { color: var(--vscode-symbolIcon-stringForeground, #ce9178); }
        .code-block .tok-com { color: var(--vscode-terminal-ansiBrightBlack, #6A737D); }
        .code-block .tok-num { color: var(--vscode-charts-green, #b5cea8); }
        .code-block .tok-fn { color: var(--vscode-symbolIcon-functionForeground, #dcdcaa); }
        .code-block .tok-type { color: var(--vscode-symbolIcon-classForeground, #4EC9B0); }
        .code-block .tok-prop { color: var(--vscode-symbolIcon-propertyForeground, #9cdcfe); }
        .code-block .tok-var { color: var(--vscode-symbolIcon-variableForeground, #9cdcfe); }
        .code-block .tok-tag { color: var(--vscode-symbolIcon-classForeground, #569cd6); }
        .code-block .tok-attr { color: var(--vscode-symbolIcon-propertyForeground, #9cdcfe); }
        .code-block .tok-lit { color: var(--vscode-charts-orange, #569cd6); }
        .code-block .tok-meta { color: var(--vscode-charts-purple, #C586C0); }
        .code-block .tok-plain { color: var(--text); }

        /* =========================================
           MARKDOWN CONTENT (PRD 7.3, FR-008)
           ========================================= */

        .message-body p {
            margin: 0 0 10px;
            line-height: 1.65;
        }

        .message-body p:last-child {
            margin-bottom: 0;
        }

        .message-body h1,
        .message-body h2,
        .message-body h3,
        .message-body h4,
        .message-body h5,
        .message-body h6 {
            margin: 18px 0 8px;
            font-weight: 700;
            line-height: 1.35;
        }

        .message-body > :first-child {
            margin-top: 0;
        }

        .message-body h1 { font-size: 16px; }
        .message-body h2 { font-size: 15px; }
        .message-body h3 { font-size: 14px; }
        .message-body h4,
        .message-body h5,
        .message-body h6 { font-size: 13px; }

        .message-body ul,
        .message-body ol {
            margin: 0 0 10px;
            padding-left: 24px;
        }

        .message-body ul ul,
        .message-body ol ul,
        .message-body ul ol,
        .message-body ol ol {
            margin: 4px 0;
        }

        .message-body li {
            margin: 4px 0;
            line-height: 1.6;
        }

        .message-body strong {
            font-weight: 700;
            color: var(--text);
        }

        .message-body li::marker {
            color: var(--muted);
        }

        /* Task list items (PRD 3.1). */

        .message-body li.task-item {
            list-style: none;
            margin-left: -18px;
        }

        .message-body li.task-done {
            color: var(--muted);
        }

        .message-body li.task-done .task-box {
            color: var(--success);
        }

        .message-body .task-box {
            font-size: 13px;
        }

        .message-body blockquote {
            margin: var(--space-2) 0;
            padding: var(--space-1) var(--space-3);

            border-left: 3px solid var(--border);
            color: var(--muted);
        }

        .message-body a {
            color: var(--link);
        }

        .message-body a:hover {
            color: var(--link-active);
        }

        .inline-code {
            padding: 1px 5px;

            border: 1px solid var(--border);
            border-radius: 4px;
            background: var(--code-bg);

            font-family: var(--mono);
            font-size: 12px;
        }

        .inline-math {
            font-family: var(--mono);
            font-size: 12.5px;
            color: var(--text);
        }

        .message-body hr {
            margin: var(--space-3) 0;

            border: none;
            border-top: 1px solid var(--border);
        }

        /* =========================================
           TABLES (PRD 3.1)
           ========================================= */

        .table-wrap {
            margin: var(--space-2) 0;

            overflow-x: auto;
        }

        .message-body table {
            border-collapse: collapse;
            width: 100%;
        }

        .message-body th,
        .message-body td {
            padding: 5px 10px;

            border: 1px solid var(--border);
        }

        .message-body th {
            background: var(--surface);
            font-weight: 600;
        }

        .message-body tbody tr:nth-child(even) {
            background: color-mix(in srgb, var(--surface) 45%, transparent);
        }

        /* =========================================
           CALLOUTS (PRD 3.6)
           ========================================= */

        .callout {
            display: flex;
            gap: var(--space-2);

            margin: var(--space-2) 0;
            padding: var(--space-2) var(--space-3);

            border: 1px solid var(--border);
            border-left-width: 3px;
            border-radius: var(--radius-button);
            background: var(--surface);
        }

        .callout-icon {
            flex: 0 0 auto;

            font-size: 13px;
            line-height: 1.55;
        }

        .callout-title {
            font-size: 11px;
            font-weight: 700;
            letter-spacing: 0.03em;
            text-transform: uppercase;
            margin-bottom: 2px;
        }

        .callout-body {
            font-size: 12.5px;
        }

        .callout-info { border-left-color: var(--info); }
        .callout-info .callout-icon, .callout-info .callout-title { color: var(--info); }

        .callout-tip { border-left-color: var(--success); }
        .callout-tip .callout-icon, .callout-tip .callout-title { color: var(--success); }

        .callout-success { border-left-color: var(--success); }
        .callout-success .callout-icon, .callout-success .callout-title { color: var(--success); }

        .callout-important { border-left-color: var(--primary); }
        .callout-important .callout-icon, .callout-important .callout-title { color: var(--primary); }

        .callout-warning { border-left-color: var(--warning); }
        .callout-warning .callout-icon, .callout-warning .callout-title { color: var(--warning); }

        .callout-error { border-left-color: var(--danger); }
        .callout-error .callout-icon, .callout-error .callout-title { color: var(--danger); }

        /* =========================================
           ACTIVITY TIMELINE (PRD 7.5, FR-013)
           ========================================= */

        .activity {
            margin: var(--space-2) 0;
            padding: 8px 12px;

            border-left: 3px solid var(--primary);
            border-radius: 6px;
            background: var(--surface);

            font-size: 12px;
            color: var(--muted);
        }

        .activity-label {
            color: var(--text);
            font-weight: 600;
        }

        /*
         * Live "Thinking" indicator: single transient element shown
         * while the model executes; removed when the run completes.
         */
        .activity-thinking {
            border-left-color: var(--primary);
        }

        .activity-thinking .activity-label::after {
            content: "...";
        }

        .activity-thinking .activity-label {
            animation: thinking-pulse 1.6s ease-in-out infinite;
        }

        @keyframes thinking-pulse {
            0%,
            100% {
                opacity: 1;
            }

            50% {
                opacity: 0.4;
            }
        }

        .activity-detail {
            margin-top: 4px;

            font-family: var(--mono);
            font-size: 11px;
            white-space: pre-wrap;
            overflow-wrap: anywhere;
        }

        .activity-detail.collapsed {
            max-height: 84px;
            overflow: hidden;
        }

        .activity-toggle {
            margin-top: 4px;
            padding: 2px 8px;

            font-size: 10px;
        }

        /* Activity-kind accents for the live timeline. */
        .activity-working { border-left-color: var(--primary); }
        .activity-attention { border-left-color: var(--warning); }
        .activity-blocked { border-left-color: var(--danger); }
        .activity-failed { border-left-color: var(--danger); }
        .activity-completed { border-left-color: var(--success); }

        .activity-head {
            display: flex;
            align-items: center;
            gap: 8px;
            flex-wrap: wrap;
        }

        .activity-tool {
            font-family: var(--mono);
            font-size: 10.5px;
            color: var(--bright);
            background: color-mix(in srgb, var(--bright) 14%, transparent);
            padding: 1px 6px;
            border-radius: 4px;
        }

        .activity-count {
            font-size: 10px;
            color: var(--muted);
        }

        /* =========================================
           INLINE ACTIVITY TRACE (PRD 7.5, FR-013)
           =========================================
           Rendered inside the assistant message card instead of as separate
           timeline entries, so each assistant turn stays a single card. */
        .activity-section {
            margin: 10px 0 0;
            padding: 8px 12px;
            border-top: 1px solid color-mix(in srgb, var(--border) 45%, transparent);
        }

        .activity-section-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            cursor: pointer;
            font-size: 11.5px;
            font-weight: 600;
            color: var(--muted);
        }

        .activity-section-head:hover { color: var(--text); }

        .activity-section-toggle {
            font-size: 10px;
            color: var(--muted);
            user-select: none;
        }

        .activity-section-list {
            margin-top: 6px;
            display: flex;
            flex-direction: column;
            gap: 6px;
        }

        .activity-inline {
            display: flex;
            align-items: flex-start;
            gap: 8px;
            padding: 6px 10px;
            border-radius: 6px;
            background: color-mix(in srgb, var(--surface) 70%, transparent);
            font-size: 12px;
        }

        .activity-inline .activity-tool {
            flex-shrink: 0;
            font-family: var(--mono);
            font-size: 10px;
            color: var(--bright);
            background: color-mix(in srgb, var(--bright) 14%, transparent);
            padding: 1px 6px;
            border-radius: 4px;
            white-space: nowrap;
        }

        .activity-inline .activity-label {
            color: var(--text);
            font-weight: 600;
        }

        .activity-inline .activity-count {
            margin-left: auto;
            font-size: 10px;
            color: var(--muted);
        }

        .activity-inline .activity-detail {
            margin-top: 4px;
            font-family: var(--mono);
            font-size: 11px;
            white-space: pre-wrap;
            overflow-wrap: anywhere;
            color: var(--muted);
        }

        /* Activity-kind accents for the inline trace. */
        .activity-working { border-left-color: var(--primary); }
        .activity-attention { border-left-color: var(--warning); }
        .activity-blocked { border-left-color: var(--danger); }
        .activity-failed { border-left-color: var(--danger); }
        .activity-completed { border-left-color: var(--success); }

        /* =========================================
           STREAMED ASSISTANT TURN (Copilot-style)
           ========================================= */
        .assistant-text[hidden] {
            display: none;
        }

        .assistant-text > :first-child {
            margin-top: 0;
        }

        .assistant-text > :last-child {
            margin-bottom: 0;
        }

        .assistant-waiting {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 2px 0;
            color: var(--muted);
            font-size: 12.5px;
        }

        .assistant-waiting-spinner {
            width: 12px;
            height: 12px;
            flex: 0 0 auto;
            border: 2px solid color-mix(in srgb, var(--muted) 35%, transparent);
            border-top-color: var(--bright);
            border-radius: 50%;
            animation: assistant-spin 0.8s linear infinite;
        }

        @keyframes assistant-spin {
            to {
                transform: rotate(360deg);
            }
        }

        .inline-tool {
            margin: 8px 0;
            border: 1px solid var(--border);
            border-radius: 8px;
            background: color-mix(in srgb, var(--surface) 72%, transparent);
            font-size: 12px;
            color: var(--muted);
        }

        .inline-tool-summary {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 7px 10px;
            list-style: none;
            cursor: pointer;
            color: var(--text);
            user-select: none;
        }

        .inline-tool-summary::-webkit-details-marker {
            display: none;
        }

        .inline-tool-icon {
            width: 14px;
            height: 14px;
            flex: 0 0 auto;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            border-radius: 50%;
            font-size: 11px;
            line-height: 1;
            color: var(--muted);
        }

        .inline-tool[data-status="running"] .inline-tool-icon {
            border: 2px solid color-mix(in srgb, var(--muted) 35%, transparent);
            border-top-color: var(--bright);
            animation: assistant-spin 0.8s linear infinite;
        }

        .inline-tool[data-status="completed"] .inline-tool-icon {
            color: var(--success);
        }

        .inline-tool[data-status="failed"] .inline-tool-icon {
            color: var(--danger);
        }

        .inline-tool[data-status="stopped"] .inline-tool-icon {
            color: var(--warning);
        }

        .inline-tool-label {
            flex: 1 1 auto;
            min-width: 0;
            overflow-wrap: anywhere;
            font-weight: 500;
        }

        .inline-tool-status {
            flex: 0 0 auto;
            font-size: 10.5px;
            color: var(--muted);
        }

        .inline-tool[data-status="completed"] .inline-tool-status {
            color: var(--success);
        }

        .inline-tool[data-status="failed"] .inline-tool-status {
            color: var(--danger);
        }

        .inline-tool-body {
            padding: 7px 10px 8px 32px;
            border-top: 1px solid color-mix(in srgb, var(--border) 60%, transparent);
            font-family: var(--mono);
            font-size: 11px;
            line-height: 1.45;
            white-space: pre-wrap;
            overflow-wrap: anywhere;
            color: var(--muted);
            max-height: 220px;
            overflow: auto;
        }

        .inline-tool-body[hidden] {
            display: none;
        }

        .assistant-error {
            margin-top: 8px;
            padding: 8px 10px;
            border: 1px solid color-mix(in srgb, var(--danger) 45%, transparent);
            border-radius: 8px;
            background: color-mix(in srgb, var(--danger) 8%, transparent);
            color: var(--text);
            font-size: 12px;
            line-height: 1.5;
        }

        /* =========================================
           PROPOSALS (PRD 7.5, FR-015/016)
           ========================================= */

        .proposal {
            margin: var(--space-3) 0;
            padding: var(--space-3) var(--space-4);

            border: 1px solid color-mix(in srgb, var(--info) 45%, transparent);
            border-radius: var(--radius-card);
            background: var(--card);

            max-width: 92%;
        }

        .proposal-title {
            font-weight: 700;
            margin-bottom: 4px;
            color: var(--bright);
        }

        .proposal-path {
            font-family: var(--mono);
            font-size: 12px;

            margin-bottom: 4px;
            overflow-wrap: anywhere;
        }

        .proposal-reason {
            font-size: 13px;
            color: var(--muted);

            margin-bottom: var(--space-3);
        }

        .proposal .buttons {
            display: flex;
            gap: var(--space-2);
            flex-wrap: wrap;
        }

        /* =========================================
           PLAN CARDS (PRD FR-010)
           ========================================= */

        .plan-card {
            margin: var(--space-3) 0;
            padding: var(--space-3) var(--space-4);

            border: 1px solid color-mix(in srgb, var(--success) 40%, transparent);
            border-radius: var(--radius-card);
            background: var(--card);

            max-width: 92%;
        }

        .plan-title {
            font-weight: 700;
            margin-bottom: 4px;
            color: var(--success);
        }

        .plan-summary {
            font-size: 13px;
            color: var(--text);
            margin-bottom: var(--space-3);
        }

        .plan-steps {
            list-style: none;
            margin: 0 0 var(--space-2);
            padding: 0;

            display: flex;
            flex-direction: column;
            gap: var(--space-2);
        }

        .plan-step {
            display: flex;
            gap: var(--space-2);
            align-items: baseline;
        }

        .plan-step-number {
            font-family: var(--mono);
            font-size: 11px;
            color: var(--muted);
        }

        .plan-step-title {
            font-size: 13px;
        }

        .plan-action-chip {
            padding: 1px 7px;

            border-radius: 999px;
            border: 1px solid var(--border);
            background: var(--surface);

            font-size: 10px;
            color: var(--muted);
            text-transform: uppercase;
            letter-spacing: 0.4px;
        }

        .plan-action-chip.action-create { color: var(--success); border-color: color-mix(in srgb, var(--success) 45%, transparent); }
        .plan-action-chip.action-edit { color: var(--info); border-color: color-mix(in srgb, var(--info) 45%, transparent); }
        .plan-action-chip.action-delete { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 45%, transparent); }

        .plan-files {
            display: flex;
            flex-wrap: wrap;
            gap: var(--space-1) var(--space-2);
            margin-top: 2px;
        }

        .plan-file {
            font-family: var(--mono);
            font-size: 11px;
            color: var(--muted);
            overflow-wrap: anywhere;
        }

        .plan-risks {
            margin: var(--space-2) 0;
            padding-left: 18px;

            font-size: 12px;
            color: var(--muted);
        }

        .plan-card .buttons {
            display: flex;
            gap: var(--space-2);
            flex-wrap: wrap;
            margin-top: var(--space-2);
        }

        /* =========================================
           CHANGED FILES (PRD FR-011)
           ========================================= */

        .changes-panel {
            padding: var(--space-2) var(--space-4);

            border-bottom: 1px solid var(--border);
            background: var(--card);
        }

        .changes-panel-title {
            font-size: 11px;
            font-weight: 700;
            color: var(--muted);
            text-transform: uppercase;
            letter-spacing: 0.5px;
            margin-bottom: var(--space-1);
        }

        .changes-list {
            display: flex;
            flex-direction: column;
        }

        .changes-row {
            display: flex;
            align-items: center;
            gap: var(--space-2);

            padding: 4px 2px;

            border: 0;
            border-radius: var(--radius-button);
            background: transparent;

            font-size: 12px;
            text-align: left;
        }

        .changes-row:hover {
            background: var(--hover);
        }

        .changes-op {
            padding: 1px 7px;

            border-radius: 999px;
            border: 1px solid var(--border);
            background: var(--surface);

            font-size: 10px;
            text-transform: uppercase;
            letter-spacing: 0.4px;
            color: var(--muted);
        }

        .changes-op.op-create { color: var(--success); border-color: color-mix(in srgb, var(--success) 45%, transparent); }
        .changes-op.op-edit { color: var(--info); border-color: color-mix(in srgb, var(--info) 45%, transparent); }
        .changes-op.op-delete { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 45%, transparent); }

        .changes-path {
            flex: 1;

            font-family: var(--mono);
            font-size: 11.5px;
            overflow-wrap: anywhere;
        }

        .changes-time {
            font-size: 10px;
            color: var(--muted);
        }

        /* =========================================
           SESSIONS (PRD FR-012)
           ========================================= */

        .session-row {
            display: flex;
            align-items: center;
            gap: var(--space-2);

            padding: 5px 6px;

            border: 1px solid transparent;
            border-radius: var(--radius-button);
            background: transparent;

            font-size: 12px;
            text-align: left;
        }

        .session-row:hover {
            background: var(--hover);
        }

        .session-row.active {
            border-color: color-mix(in srgb, var(--info) 50%, transparent);
        }

        .session-title {
            flex: 1;

            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .session-meta {
            font-size: 10px;
            color: var(--muted);
            white-space: nowrap;
        }

        .session-delete {
            padding: 0 6px;

            border: 0;
            border-radius: 50%;
            background: transparent;

            color: var(--muted);
            font-size: 13px;
            line-height: 1.4;
        }

        .session-delete:hover {
            color: var(--danger);
            background: color-mix(in srgb, var(--danger) 14%, transparent);
        }

        /* =========================================
           MCP STATUS (PRD FR-020)
           ========================================= */

        .mcp-status {
            align-self: center;

            padding: 2px 9px;

            border: 1px solid var(--border);
            border-radius: 999px;
            background: var(--surface);

            font-size: 10.5px;
            color: var(--muted);
            white-space: nowrap;
        }

        .mcp-status.ok {
            color: var(--success);
            border-color: rgba(69, 232, 121, 0.45);
        }

        .mcp-status.error {
            color: var(--danger);
            border-color: rgba(255, 86, 86, 0.45);
        }

        /* =========================================
           COPILOT-STYLE LIVE ACTIVITY PANEL
           ========================================= */

        .live-activity-panel {
            margin: var(--space-2) 0 var(--space-3);
            border: 1px solid var(--border);
            border-radius: var(--radius-card);
            background: color-mix(in srgb, var(--surface) 88%, var(--bg));
            overflow: hidden;
            font-size: 12px;
        }

        .live-activity-panel.has-error {
            border-color: color-mix(in srgb, var(--danger) 55%, var(--border));
        }

        .live-activity-panel.is-paused {
            border-color: color-mix(in srgb, var(--warning) 55%, var(--border));
        }

        .live-activity-panel.is-completed {
            border-color: color-mix(in srgb, var(--success) 40%, var(--border));
        }

        .lap-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            flex-wrap: wrap;
            padding: 8px 12px;
            background: color-mix(in srgb, var(--card) 75%, var(--surface));
            border-bottom: 1px solid var(--border);
        }

        .lap-phase-group {
            display: flex;
            align-items: center;
            gap: 8px;
            min-width: 0;
            flex: 1 1 auto;
        }

        .lap-dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            flex: 0 0 auto;
            background: var(--muted);
        }

        .lap-dot.active {
            background: var(--bright);
            box-shadow: 0 0 8px color-mix(in srgb, var(--bright) 80%, transparent);
            animation: lap-pulse 1.4s ease-in-out infinite;
        }

        .lap-dot.warn { background: var(--warning); }
        .lap-dot.error { background: var(--danger); }
        .lap-dot.ok { background: var(--success); }

        @keyframes lap-pulse {
            0%, 100% { opacity: 1; transform: scale(1); }
            50% { opacity: 0.45; transform: scale(0.85); }
        }

        .lap-phase-label {
            font-weight: 600;
            color: var(--text);
            white-space: nowrap;
        }

        .lap-elapsed {
            font-family: var(--mono);
            font-size: 11px;
            color: var(--muted);
            white-space: nowrap;
        }

        .lap-indicators {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            flex-wrap: wrap;
        }

        .lap-badge {
            font-size: 10px;
            padding: 1px 6px;
            border-radius: 999px;
            border: 1px solid var(--border);
            background: var(--surface);
            color: var(--muted);
            white-space: nowrap;
        }

        .lap-badge.active {
            border-color: color-mix(in srgb, var(--bright) 50%, transparent);
            color: var(--bright);
        }

        .lap-badge.warn {
            border-color: color-mix(in srgb, var(--warning) 55%, transparent);
            color: var(--warning);
        }

        .lap-badge.error {
            border-color: color-mix(in srgb, var(--danger) 55%, transparent);
            color: var(--danger);
        }

        .lap-badge.ok {
            border-color: color-mix(in srgb, var(--success) 55%, transparent);
            color: var(--success);
        }

        .lap-controls {
            display: flex;
            align-items: center;
            gap: 4px;
            flex-wrap: wrap;
        }

        .lap-btn {
            padding: 2px 8px;
            font-size: 11px;
            border: 1px solid var(--border);
            border-radius: 4px;
            background: var(--secondary-bg);
            color: var(--text);
            cursor: pointer;
        }

        .lap-btn:hover:not(:disabled) {
            background: var(--secondary-hover);
        }

        .lap-btn:disabled {
            opacity: 0.45;
            cursor: default;
        }

        .lap-btn.danger {
            border-color: color-mix(in srgb, var(--danger) 45%, transparent);
            color: var(--danger);
        }

        .lap-body {
            padding: 8px 12px;
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        .lap-task-title {
            font-weight: 600;
            color: var(--text);
            overflow-wrap: anywhere;
        }

        .lap-current-op {
            display: flex;
            align-items: center;
            gap: 6px;
            color: var(--bright);
            font-family: var(--mono);
            font-size: 11.5px;
            overflow-wrap: anywhere;
        }

        .lap-last-success {
            font-size: 11px;
            color: var(--muted);
            overflow-wrap: anywhere;
        }

        .lap-stall-banner {
            padding: 6px 8px;
            border-radius: 6px;
            border: 1px solid color-mix(in srgb, var(--warning) 55%, transparent);
            background: color-mix(in srgb, var(--warning) 10%, var(--surface));
            color: var(--warning);
            font-size: 11.5px;
        }

        .lap-summary {
            font-size: 11.5px;
            color: var(--muted);
            padding: 4px 8px;
            border-radius: 6px;
            background: color-mix(in srgb, var(--bg) 55%, transparent);
        }

        .lap-errors {
            display: flex;
            flex-direction: column;
            gap: 4px;
        }

        .lap-error-item {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 8px;
            padding: 6px 8px;
            border-radius: 6px;
            border: 1px solid color-mix(in srgb, var(--danger) 45%, transparent);
            background: color-mix(in srgb, var(--danger) 10%, var(--surface));
            color: var(--text);
            font-size: 11.5px;
        }

        .lap-error-item.resolved {
            border-color: color-mix(in srgb, var(--success) 35%, transparent);
            background: color-mix(in srgb, var(--success) 8%, var(--surface));
        }

        .lap-section-label {
            font-size: 10.5px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.04em;
            color: var(--muted);
            margin-bottom: 4px;
        }

        .lap-plan-list {
            display: flex;
            flex-direction: column;
            gap: 4px;
        }

        .lap-plan-item {
            display: flex;
            align-items: flex-start;
            gap: 6px;
            font-size: 11.5px;
            padding: 3px 6px;
            border-radius: 4px;
            background: color-mix(in srgb, var(--bg) 40%, transparent);
        }

        .lap-plan-status {
            flex: 0 0 auto;
            font-size: 10px;
            font-weight: 600;
            padding: 1px 5px;
            border-radius: 4px;
            text-transform: capitalize;
        }

        .lap-plan-status.pending { color: var(--muted); background: var(--secondary-bg); }
        .lap-plan-status.in_progress { color: var(--bright); background: color-mix(in srgb, var(--bright) 16%, transparent); }
        .lap-plan-status.completed { color: var(--success); background: color-mix(in srgb, var(--success) 16%, transparent); }
        .lap-plan-status.failed { color: var(--danger); background: color-mix(in srgb, var(--danger) 16%, transparent); }
        .lap-plan-status.blocked { color: var(--warning); background: color-mix(in srgb, var(--warning) 16%, transparent); }
        .lap-plan-status.skipped { color: var(--muted); background: var(--secondary-bg); text-decoration: line-through; }

        .lap-details {
            border-top: 1px solid var(--border);
            padding-top: 8px;
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        .lap-tabs {
            display: flex;
            gap: 4px;
            flex-wrap: wrap;
        }

        .lap-tab {
            padding: 3px 8px;
            font-size: 11px;
            border: 1px solid var(--border);
            border-radius: 4px;
            background: transparent;
            color: var(--muted);
            cursor: pointer;
        }

        .lap-tab.active {
            background: color-mix(in srgb, var(--primary) 18%, transparent);
            border-color: color-mix(in srgb, var(--primary) 50%, transparent);
            color: var(--text);
        }

        .lap-events-list {
            max-height: 220px;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 4px;
        }

        .lap-event-row {
            display: flex;
            align-items: baseline;
            gap: 6px;
            font-size: 11px;
            padding: 3px 6px;
            border-radius: 4px;
            background: color-mix(in srgb, var(--bg) 50%, transparent);
        }

        .lap-event-time {
            flex: 0 0 auto;
            font-family: var(--mono);
            font-size: 10px;
            color: var(--muted);
        }

        .lap-event-desc {
            flex: 1 1 auto;
            min-width: 0;
            overflow-wrap: anywhere;
            color: var(--text);
        }

        .lap-event-dur {
            flex: 0 0 auto;
            font-family: var(--mono);
            font-size: 10px;
            color: var(--muted);
        }

        .lap-cmd-card {
            border: 1px solid var(--border);
            border-radius: 6px;
            padding: 6px 8px;
            background: var(--code-bg);
            display: flex;
            flex-direction: column;
            gap: 4px;
        }

        .lap-cmd-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
            flex-wrap: wrap;
        }

        .lap-cmd-title {
            font-family: var(--mono);
            font-size: 11px;
            font-weight: 600;
            color: var(--text);
            overflow-wrap: anywhere;
        }

        .lap-cmd-preview {
            margin: 0;
            padding: 6px;
            border-radius: 4px;
            background: rgba(0, 0, 0, 0.25);
            font-family: var(--mono);
            font-size: 10.5px;
            max-height: 110px;
            overflow: auto;
            white-space: pre-wrap;
            overflow-wrap: anywhere;
            color: var(--muted);
        }

        .lap-files-list {
            display: flex;
            flex-wrap: wrap;
            gap: 4px;
        }

        .lap-file-chip {
            font-family: var(--mono);
            font-size: 11px;
            padding: 2px 7px;
            border-radius: 4px;
            border: 1px solid var(--border);
            background: var(--surface);
            color: var(--link);
            cursor: pointer;
        }

        .lap-file-chip:hover {
            background: var(--hover);
        }

        .background-ops-bar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding: 5px 10px;
            margin-bottom: 6px;
            border: 1px solid var(--border);
            border-radius: 6px;
            background: var(--surface);
            font-size: 11px;
        }

        .background-ops-summary {
            display: flex;
            align-items: center;
            gap: 6px;
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .background-ops-actions {
            display: flex;
            align-items: center;
            gap: 4px;
            flex: 0 0 auto;
        }

        .cmd-output-pre {
            margin: 0;
            padding: 10px;
            border-radius: 6px;
            background: var(--code-bg);
            font-family: var(--mono);
            font-size: 11.5px;
            max-height: 55vh;
            overflow: auto;
            white-space: pre-wrap;
            overflow-wrap: anywhere;
            color: var(--text);
        }

        /* =========================================
           MODEL REASONING (collapsed diagnostic)
           ========================================= */

        .reasoning-block {
            margin: 8px 0;

            border: 1px dashed var(--border);
            border-radius: 8px;

            font-size: 12px;
            color: var(--muted);
        }

        .reasoning-block summary {
            padding: 5px 10px;

            cursor: pointer;
            user-select: none;
        }

        .reasoning-body {
            padding: 0 10px 8px;

            white-space: pre-wrap;
            word-break: break-word;
        }

        /* =========================================
           COMPOSER (PRD 7.7, FR-009/010)
           ========================================= */

        .composer {
            padding: var(--space-3) var(--space-4) var(--space-4);

            border-top: 1px solid var(--border);
            background: var(--card);
        }

        .composer.dragging {
            outline: 2px dashed var(--bright);
            outline-offset: -6px;
        }

        /*
         * Execution checkpoint bar: only visible while a resumable
         * checkpoint exists or automatic continuation is configured.
         * It sits above the prompt so the resume action is always in
         * the same place.
         */
        .execution-bar {
            display: none !important;
        }

        .attachment-zone {
            position: relative;

            display: flex;
            flex-direction: column;
            gap: var(--space-2);
        }

        .attachment-list {
            display: flex;
            flex-wrap: wrap;
            gap: var(--space-2);
        }

        .attachment-list:empty {
            display: none;
        }

        .attachment-chip {
            display: inline-flex;
            align-items: center;
            gap: 6px;

            padding: 4px 10px;

            border: 1px solid var(--border);
            border-radius: 999px;
            background: var(--surface);

            font-size: 11px;
        }

        .attachment-name {
            max-width: 220px;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        /*
         * Rejected uploads (binary/unsupported or oversized): visible
         * in the composer with the reason, so a failed attach is
         * obvious instead of only a status-bar flash.
         */
        .attachment-chip.rejected {
            border-color: var(--danger);
            background: color-mix(in srgb, var(--danger) 12%, var(--surface));
            color: var(--danger);
        }

        .attachment-chip.rejected .attachment-name {
            color: var(--danger);
        }

        .attachment-remove {
            padding: 0 6px;

            border: 0;
            border-radius: 50%;
            background: transparent;

            color: var(--muted);
            font-size: 13px;
            line-height: 1.4;
        }

        .attachment-remove:hover {
            color: var(--danger);
            background: color-mix(in srgb, var(--danger) 14%, transparent);
        }

        textarea {
            width: 100%;
            min-height: 64px;
            max-height: 200px;

            resize: vertical;
            padding: 10px 12px;

            border: 1px solid var(--input-border);
            border-radius: 8px;
            background: var(--input-bg);
            color: var(--input-fg);
            font-size: 12.5px;
            line-height: 1.45;

            outline: none;
            transition: border-color 0.15s;
        }

        textarea::placeholder {
            color: var(--muted);
        }

        textarea:focus {
            border-color: var(--bright);
        }

        .composer-row {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px 8px;

            margin-top: 8px;
        }

        .attachment-plus {
            width: 26px;
            height: 26px;
            padding: 0;
            border: 1px solid var(--border);
            background: transparent;
            color: var(--muted);

            font-size: 17px;
            line-height: 1;
            display: flex;
            align-items: center;
            justify-content: center;
            border-radius: 6px;
            flex-shrink: 0;
            cursor: pointer;
            transition: color 0.15s, background-color 0.15s, border-color 0.15s;
        }

        .attachment-plus:hover {
            color: var(--text);
            background: var(--hover);
            border-color: var(--bright);
        }

        .attachment-plus.open {
            background: var(--primary);
            border-color: var(--primary);
            color: var(--primary-fg);
        }

        .attachment-hint {
            font-size: 10.5px;
            color: var(--muted);
            line-height: 1.3;
            flex: 1 1 160px;
            min-width: 0;
        }

        .attachment-warning {
            margin: 6px 0 0;
            padding: 6px 8px;

            border: 1px solid color-mix(in srgb, var(--warning) 45%, transparent);
            border-radius: 6px;
            background: color-mix(in srgb, var(--warning) 10%, transparent);

            color: var(--text);
            font-size: 11px;
            line-height: 1.4;
        }

        .composer-spacer {
            display: none;
        }

        #pause {
            background: var(--secondary-bg);
            color: var(--secondary-fg);
            border: 1px solid var(--border);
            border-radius: 6px;
            padding: 5px 11px;
            font-size: 12px;
            font-weight: 500;
            flex-shrink: 0;
            cursor: pointer;
            transition: background-color 0.15s, border-color 0.15s;
        }

        #pause:hover:not(:disabled) {
            background: var(--secondary-hover);
            border-color: var(--warning);
        }

        #pause:disabled {
            opacity: 0.35;
            cursor: default;
        }

        #send {
            background: var(--primary);
            color: var(--primary-fg);
            border: 1px solid transparent;
            border-radius: 6px;
            padding: 5px 14px;
            font-size: 12px;
            font-weight: 600;
            flex-shrink: 0;
            cursor: pointer;
            transition: background-color 0.15s;
        }

        #send:hover:not(:disabled) {
            background: var(--primary-hover);
        }

        #send.running {
            background: color-mix(in srgb, var(--danger) 14%, transparent);
            color: var(--danger);
            border-color: color-mix(in srgb, var(--danger) 32%, transparent);
        }

        #send.running:hover:not(:disabled) {
            background: color-mix(in srgb, var(--danger) 24%, transparent);
            border-color: color-mix(in srgb, var(--danger) 55%, transparent);
        }

        #send:disabled {
            opacity: 0.5;
            cursor: default;
        }

        .messages::-webkit-scrollbar,
        textarea::-webkit-scrollbar {
            width: 8px;
            height: 8px;
        }

        .messages::-webkit-scrollbar-thumb,
        textarea::-webkit-scrollbar-thumb {
            background: var(--border);
            border-radius: 4px;
        }

        .messages::-webkit-scrollbar-thumb:hover,
        textarea::-webkit-scrollbar-thumb:hover {
            background: var(--muted);
        }

        .attachment-menu {
            /*
             * Anchored to the composer zone: pops up just above the
             * textarea regardless of composer height or scroll.
             */
            position: absolute;
            bottom: calc(100% + var(--space-2));
            left: 0;
            z-index: 30;

            min-width: 230px;
            padding: 6px;

            border: 1px solid var(--border);
            border-radius: var(--radius-button);
            background: var(--card);

            box-shadow: 0 8px 24px var(--shadow);
        }

        .attachment-menu-item {
            display: flex;
            align-items: center;
            gap: 8px;

            width: 100%;
            padding: 8px 10px;

            border: 0;
            border-radius: 8px;
            background: transparent;

            text-align: left;
            font-size: 13px;
        }

        .attachment-menu-item:hover {
            background: var(--hover);
        }

        .attachment-menu-note {
            padding: 6px 10px 4px;

            font-size: 10px;
            color: var(--muted);
        }

        /* =========================================
           WORKSPACE DASHBOARD (PRD 7.7)
           ========================================= */

        .workspace-dashboard {
            position: fixed;
            inset: 0;
            z-index: 40;

            display: flex;
            align-items: center;
            justify-content: center;

            background: rgba(10, 12, 16, 0.72);
        }

        .workspace-dashboard-panel {
            display: flex;
            flex-direction: column;
            gap: var(--space-3);

            width: min(680px, calc(100vw - 48px));
            max-height: min(560px, calc(100vh - 96px));
            padding: var(--space-4);

            border: 1px solid var(--border);
            border-radius: var(--radius-card);
            background: var(--card);

            box-shadow: 0 16px 48px var(--shadow);
        }

        .workspace-dashboard-header {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: var(--space-3);
        }

        .workspace-dashboard-title {
            font-size: 17px;
            font-weight: 700;
        }

        .workspace-dashboard-subtitle {
            font-size: 12px;
            color: var(--muted);
        }

        .workspace-dashboard-search {
            padding: 8px 12px;

            border: 1px solid var(--border);
            border-radius: var(--radius-input);
            background: var(--surface);
            color: var(--text);
        }

        .workspace-file-list {
            flex: 1;
            min-height: 120px;

            overflow-y: auto;

            border: 1px solid var(--border);
            border-radius: var(--radius-input);
            background: var(--bg);
        }

        .workspace-select-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: var(--space-3);

            padding: 4px 2px;
        }

        .workspace-select-all-label {
            display: flex;
            align-items: center;
            gap: var(--space-2);

            font-size: 12px;
            cursor: pointer;
            user-select: none;
        }

        .workspace-select-all-label input[type="checkbox"],
        .workspace-file-row input[type="checkbox"] {
            margin: 0;
            accent-color: var(--primary);
        }

        .workspace-select-actions {
            display: flex;
            align-items: center;
            gap: var(--space-3);
        }

        .workspace-select-hint {
            font-size: 11px;
            color: var(--muted);
            white-space: nowrap;
        }

        button.workspace-link-button {
            padding: 2px 4px;

            border: 0;
            background: transparent;
            color: var(--link);

            font-size: 11px;
        }

        button.workspace-link-button:hover:not(:disabled) {
            background: transparent;
            text-decoration: underline;
        }

        button.workspace-link-button:disabled {
            color: var(--muted);
            opacity: 1;
        }

        .workspace-file-row {
            display: flex;
            align-items: center;
            gap: var(--space-2);

            padding: 7px 12px;

            border-bottom: 1px solid var(--border);

            cursor: pointer;
        }

        .workspace-file-row:last-child {
            border-bottom: 0;
        }

        .workspace-file-row:hover {
            background: var(--hover);
        }

        .workspace-file-row.selected {
            background: color-mix(in srgb, var(--primary) 14%, transparent);
        }

        .workspace-file-row.selected:hover {
            background: color-mix(in srgb, var(--primary) 20%, transparent);
        }

        .workspace-file-path {
            flex: 1;
            min-width: 0;

            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;

            font-family: var(--mono);
            font-size: 12px;
        }

        .workspace-file-size {
            font-size: 11px;
            color: var(--muted);
        }

        .workspace-empty {
            padding: var(--space-5);
            color: var(--muted);
            text-align: center;
        }

        .workspace-dashboard-footer {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: var(--space-3);
        }

        .workspace-dashboard-actions {
            display: flex;
            gap: var(--space-2);
        }
    </style>
</head>

<body>

    <div class="app">

        <!-- =====================================
             HEADER (PRD 7.1, FR-001)
             ===================================== -->

        <header class="header">

            <div class="brand">
                <div class="brand-mark" aria-hidden="true">L</div>

                <div>
                    <div class="brand-name">LocalSatur AI</div>
                    <div id="project-name" class="brand-subtitle" title="LocalSatur AI workspace">LocalSatur AI workspace</div>
                </div>
            </div>

            <div
                id="status"
                class="status"
                role="status"
                aria-live="polite"
            >
                Ready
            </div>

            <div class="header-actions">
                <button
                    id="sessions-button"
                    class="icon"
                    type="button"
                    title="Chat sessions"
                    aria-expanded="false"
                    aria-controls="sessions-panel"
                >
                    Sessions
                </button>

                <button
                    id="changed-files-button"
                    class="icon hidden"
                    type="button"
                    title="Files changed in this session"
                    aria-expanded="false"
                    aria-controls="changed-files-panel"
                >
                    Changes
                </button>

                <button
                    id="new-chat"
                    class="icon"
                    type="button"
                    title="New session"
                    aria-label="Start a new session"
                >
                    + New
                </button>

            </div>

        </header>

        <!-- =====================================
             CHANGED FILES (PRD FR-011)
             ===================================== -->

        <div
            id="changed-files-panel"
            class="changes-panel hidden"
        >

            <div class="changes-panel-title">
                Files changed this session
            </div>

            <div
                id="changed-files-list"
                class="changes-list"
            >
            </div>

        </div>

        <div
            id="sessions-panel"
            class="changes-panel hidden"
        >

            <div class="changes-panel-title">
                Chat sessions
            </div>

            <div
                id="sessions-list"
                class="changes-list"
            >
            </div>

        </div>

        <!-- =====================================
             MODE NAVIGATION (PRD 7.1, FR-002)
             ===================================== -->

        <nav
            class="mode-nav"
            role="tablist"
            aria-label="Assistant mode"
        >

            <button
                class="mode-tab active"
                type="button"
                role="tab"
                aria-selected="true"
                data-mode="ask"
            >
                Ask
            </button>

            <button
                class="mode-tab"
                type="button"
                role="tab"
                aria-selected="false"
                data-mode="plan"
            >
                Plan
            </button>

            <button
                class="mode-tab"
                type="button"
                role="tab"
                aria-selected="false"
                data-mode="agent"
            >
                Agent
            </button>

            <!--
                The authoritative mode value lives here, hidden: the
                visible tabs above write to it and listeners read it.
            -->
            <select
                id="mode"
                class="visually-hidden"
                aria-hidden="true"
                tabindex="-1"
            >
                <option
                    value="ask"
                    selected
                >
                    Ask
                </option>
                <option value="plan">
                    Plan
                </option>
                <option value="agent">
                    Agent
                </option>
            </select>

            <!--
                Agent permission menu (PRD Scope B, 4.2). Shown as a
                compact dropdown inside the existing mode navigation,
                so no permanent tab or header redesign is needed.
            -->
            <div class="permissions-wrap">
                <button
                    id="permissions-button"
                    class="permissions-button"
                    type="button"
                    title="Agent permissions"
                    aria-haspopup="true"
                    aria-expanded="false"
                >
                    <span
                        id="permissions-dot"
                        class="permissions-dot manual"
                        aria-hidden="true"
                    ></span>
                    <span id="permissions-label">Manual</span>
                    <span aria-hidden="true">▾</span>
                </button>

                <div
                    id="permissions-menu"
                    class="permissions-menu hidden"
                    role="menu"
                >
                    <div class="permissions-section-label">
                        Agent Mode
                    </div>
                    <div class="permissions-section-label">
                        Permissions
                    </div>

                    <button
                        class="permissions-item"
                        type="button"
                        role="menuitemradio"
                        aria-checked="true"
                        data-permission="manual"
                    >
                        <span>Manual Permissions</span>
                        <span class="check" aria-hidden="true">✓</span>
                    </button>

                    <button
                        class="permissions-item"
                        type="button"
                        role="menuitemradio"
                        aria-checked="false"
                        data-permission="assisted"
                    >
                        <span>Assisted Permissions</span>
                        <span class="check" aria-hidden="true">✓</span>
                    </button>

                    <button
                        class="permissions-item"
                        type="button"
                        role="menuitemradio"
                        aria-checked="false"
                        data-permission="allow-all"
                    >
                        <span>Allow All</span>
                        <span class="check" aria-hidden="true">✓</span>
                    </button>

                    <div class="permissions-divider"></div>

                    <div class="permissions-section-label">
                        Security
                    </div>

                    <div class="sandbox-row">
                        <span class="sandbox-label">
                            Terminal Sandboxing
                        </span>

                        <span class="sandbox-toggle">
                            <input
                                id="sandbox-toggle"
                                type="checkbox"
                                aria-label="Terminal sandboxing"
                            >
                            <span class="track" aria-hidden="true"></span>
                            <span class="thumb" aria-hidden="true"></span>
                        </span>
                    </div>

                    <div class="sandbox-note">
                        Confines terminal commands to the workspace. This
                        is a restricted execution boundary, not full
                        OS-level isolation.
                    </div>

                    <div class="permissions-divider"></div>

                    <button
                        id="permissions-learn-more"
                        class="permissions-learn-more"
                        type="button"
                    >
                        Learn more about permissions
                    </button>
                </div>
            </div>

        </nav>

        <!-- =====================================
             PROVIDER / MODEL CONFIG (PRD 7.2)
             ===================================== -->

        <div class="config-bar">

            <div class="config-row">

                <div class="config-field">
                    <label for="provider">Provider</label>

                    <select
                        id="provider"
                        aria-label="AI provider"
                    >
                    </select>
                </div>

                <div class="config-field">
                    <label for="model">Model</label>

                    <select
                        id="model"
                        aria-label="AI model"
                    >
                    </select>
                </div>

                <div
                    id="model-capabilities"
                    class="model-capabilities"
                    aria-live="polite"
                    aria-label="Selected model capabilities"
                ></div>

                <button
                    id="refresh-models"
                    class="icon"
                    type="button"
                    title="Refresh models"
                    aria-label="Refresh model list"
                >
                    ↻
                </button>

                <button
                    id="api-key-button"
                    class="icon"
                    type="button"
                    title="Configure provider API key"
                >
                    API Key
                </button>

                <button
                    id="integrations-button"
                    class="icon"
                    type="button"
                    title="Manage integrations"
                    aria-label="Manage integrations"
                    aria-expanded="false"
                    aria-controls="integrations-panel"
                >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M9 2v6"></path>
                        <path d="M15 2v6"></path>
                        <path d="M6 8h12v3a6 6 0 0 1-6 6 6 6 0 0 1-6-6V8Z"></path>
                        <path d="M12 17v5"></path>
                    </svg>
                    <span class="integration-label">Integrations</span>
                    <span id="integrations-dot" class="integration-dot" aria-hidden="true"></span>
                </button>

                <span
                    id="mcp-status"
                    class="mcp-status hidden"
                    role="status"
                >
                </span>

            </div>

            <!-- =====================================
                 INTEGRATIONS PANEL
                 ===================================== -->

            <div
                id="integrations-panel"
                class="integrations-popover hidden"
                role="dialog"
                aria-label="Integrations"
            >
                <div class="integrations-head">
                    <div class="integrations-title">Integrations</div>
                    <button
                        id="integrations-close"
                        type="button"
                        title="Close integrations"
                        aria-label="Close integrations"
                    >
                        ×
                    </button>
                </div>

                <div class="integrations-subtitle">
                    Manage external tools and capabilities for your AI Agent.
                </div>

                <div id="rea-card" class="integration-card">
                    <div class="integration-card-head">
                        <div class="integration-icon" aria-hidden="true">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M21 8.5 12 3 3 8.5v7L12 21l9-5.5v-7Z"></path>
                                <path d="m3 8.5 9 5.5 9-5.5"></path>
                                <path d="M12 14v7"></path>
                            </svg>
                        </div>

                        <div class="integration-heading">
                            <div class="integration-name">
                                Reverse Engineer Anything (REA)
                            </div>
                            <div id="rea-version" class="integration-meta">
                                REA v6.9.0 · MCP
                            </div>
                        </div>

                        <label class="switch" title="Enable or disable REA">
                            <input
                                id="rea-toggle"
                                type="checkbox"
                                aria-label="Enable Reverse Engineer Anything"
                            >
                            <span class="switch-track" aria-hidden="true"></span>
                        </label>
                    </div>

                    <div class="integration-description">
                        Advanced software inspection and reverse-engineering capabilities.
                    </div>

                    <div class="integration-badges">
                        <span id="rea-installed-badge" class="badge">Not Installed</span>
                        <span id="rea-state-badge" class="badge">Disabled</span>
                    </div>

                    <div id="rea-error" class="integration-error hidden"></div>

                    <label class="integration-option">
                        <input id="rea-use-in-chat" type="checkbox">
                        Use in Chat
                    </label>

                    <label
                        id="rea-php-option"
                        class="integration-option"
                        title="Expose REA tools that provide PHP implementation analysis"
                    >
                        <input
                            id="rea-php-implementation"
                            type="checkbox"
                            aria-label="Enable PHP implementation tools"
                        >
                        PHP Implementation
                    </label>

                    <div class="integration-actions">
                        <button
                            id="rea-manage"
                            class="primary"
                            type="button"
                        >
                            Manage REA
                        </button>

                        <button
                            id="rea-configure"
                            type="button"
                        >
                            Configure
                        </button>

                        <button
                            id="rea-docs"
                            type="button"
                        >
                            Docs
                        </button>
                    </div>

                    <div id="rea-provider-note" class="integration-note hidden"></div>
                </div>

                <div id="php-card" class="integration-card">
                    <div class="integration-card-head">
                        <div class="integration-icon" aria-hidden="true">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                                <path d="m8 8-4 4 4 4"></path>
                                <path d="m16 8 4 4-4 4"></path>
                                <path d="M13.5 5 10.5 19"></path>
                            </svg>
                        </div>

                        <div class="integration-heading">
                            <div class="integration-name">
                                PHP Reverse Engineering
                            </div>
                            <div id="php-version" class="integration-meta">
                                PHP Analyzer + MCP
                            </div>
                        </div>

                        <label class="switch" title="Enable or disable PHP analysis">
                            <input
                                id="php-toggle"
                                type="checkbox"
                                aria-label="Enable PHP Reverse Engineering"
                            >
                            <span class="switch-track" aria-hidden="true"></span>
                        </label>
                    </div>

                    <div class="integration-description">
                        Static PHP project analysis: frameworks, classes, functions, dependencies, routes, database usage, Composer packages and security findings.
                    </div>

                    <div class="integration-badges">
                        <span id="php-installed-badge" class="badge">PHP Not Detected</span>
                        <span id="php-state-badge" class="badge">Disabled</span>
                    </div>

                    <div id="php-error" class="integration-error hidden"></div>

                    <label class="integration-option">
                        <input id="php-use-in-chat" type="checkbox">
                        Use in Chat
                    </label>

                    <div class="integration-actions">
                        <button
                            id="php-restart"
                            class="primary"
                            type="button"
                        >
                            Restart
                        </button>

                        <button
                            id="php-configure"
                            type="button"
                        >
                            Configure
                        </button>

                        <button
                            id="php-docs"
                            type="button"
                        >
                            Documentation
                        </button>
                    </div>

                    <div id="php-provider-note" class="integration-note hidden"></div>
                </div>

                <div class="integrations-section-title">
                    Other Integrations
                </div>

                <button
                    id="opencode-integration"
                    class="integration-row"
                    type="button"
                    title="Open provider settings"
                >
                    <span class="integration-row-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <rect x="3" y="5" width="18" height="14" rx="2"></rect>
                            <path d="m7 9 3 3-3 3"></path>
                            <path d="M13 15h4"></path>
                        </svg>
                    </span>
                    <span class="integration-row-text">
                        <span class="integration-row-title">OpenCode CLI</span>
                        <span class="integration-row-subtitle">Command-line agent integration</span>
                    </span>
                    <span class="integration-row-status">Built-in</span>
                </button>

                <button
                    id="mcp-integration"
                    class="integration-row"
                    type="button"
                    title="Open MCP server settings"
                >
                    <span class="integration-row-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <circle cx="12" cy="5" r="2.5"></circle>
                            <circle cx="5" cy="18" r="2.5"></circle>
                            <circle cx="19" cy="18" r="2.5"></circle>
                            <path d="M12 7.5v4"></path>
                            <path d="M10 13.5 6.5 16"></path>
                            <path d="m14 13.5 3.5 2.5"></path>
                        </svg>
                    </span>
                    <span class="integration-row-text">
                        <span class="integration-row-title">MCP Servers</span>
                        <span class="integration-row-subtitle">Manage additional MCP integrations</span>
                    </span>
                    <span class="integration-row-status">›</span>
                </button>
            </div>

            <!-- =====================================
                 PROVIDER CREDENTIALS DIRECTORY
                 ===================================== -->

            <div
                id="provider-directory"
                class="provider-directory hidden"
                role="dialog"
                aria-modal="true"
                aria-labelledby="provider-directory-title"
            >
                <div class="provider-directory-head">
                    <div
                        id="provider-directory-title"
                        class="provider-directory-title"
                    >
                        Provider Credentials
                    </div>

                    <button
                        id="provider-directory-close"
                        type="button"
                        title="Close provider credentials"
                        aria-label="Close provider credentials"
                    >
                        ×
                    </button>
                </div>

                <input
                    id="provider-search"
                    type="search"
                    placeholder="Search providers..."
                    aria-label="Search providers"
                    autocomplete="off"
                >

                <div
                    id="provider-categories"
                    class="provider-categories"
                    role="tablist"
                    aria-label="Provider categories"
                ></div>

                <button
                    id="provider-add-custom"
                    class="primary provider-add-custom"
                    type="button"
                >
                    Add Custom Provider
                </button>

                <div
                    id="provider-list"
                    class="provider-list"
                    role="list"
                ></div>

                <div
                    id="provider-form"
                    class="provider-form hidden"
                >
                    <div class="provider-form-head">
                        <button
                            id="provider-form-back"
                            type="button"
                            title="Back to provider list"
                            aria-label="Back to provider list"
                        >
                            ←
                        </button>

                        <div
                            id="provider-form-logo"
                            class="provider-logo"
                            aria-hidden="true"
                        ></div>

                        <div>
                            <div
                                id="provider-form-name"
                                class="provider-form-name"
                            ></div>
                            <div
                                id="provider-form-identifier"
                                class="provider-item-identifier"
                            ></div>
                        </div>
                    </div>

                    <div
                        id="provider-form-description"
                        class="provider-form-description"
                    ></div>

                    <label
                        id="provider-name-label"
                        class="provider-field-label hidden"
                        for="provider-name"
                    >
                        Provider name
                    </label>

                    <input
                        id="provider-name"
                        class="provider-input hidden"
                        type="text"
                        maxlength="80"
                        autocomplete="off"
                        placeholder="Company AI Gateway"
                    >

                    <label
                        id="provider-model-label"
                        class="provider-field-label hidden"
                        for="provider-model"
                    >
                        Model
                    </label>

                    <input
                        id="provider-model"
                        class="provider-input hidden"
                        type="text"
                        maxlength="200"
                        autocomplete="off"
                        spellcheck="false"
                        placeholder="Model ID, e.g. gpt-4o-mini"
                    >

                    <label
                        id="provider-description-label"
                        class="provider-field-label hidden"
                        for="provider-description-input"
                    >
                        Description (optional)
                    </label>

                    <input
                        id="provider-description-input"
                        class="provider-input hidden"
                        type="text"
                        maxlength="300"
                        autocomplete="off"
                        placeholder="Internal OpenAI-compatible gateway"
                    >

                    <label
                        id="provider-enabled-row"
                        class="provider-field-label hidden"
                    >
                        <input id="provider-enabled" type="checkbox" checked>
                        Enabled
                    </label>

                    <label
                        id="provider-key-label"
                        class="provider-field-label"
                        for="provider-key"
                    >
                        API key
                    </label>

                    <div id="provider-key-row" class="provider-key-row">
                        <input
                            id="provider-key"
                            class="provider-input"
                            type="password"
                            autocomplete="off"
                            spellcheck="false"
                            placeholder="Paste the API key"
                        >
                        <button
                            id="provider-key-toggle"
                            type="button"
                            title="Show or hide the API key"
                        >
                            Show
                        </button>
                    </div>

                    <label
                        id="provider-endpoint-label"
                        class="provider-field-label"
                        for="provider-endpoint"
                    >
                        Endpoint
                    </label>

                    <input
                        id="provider-endpoint"
                        class="provider-input"
                        type="url"
                        autocomplete="off"
                        spellcheck="false"
                        placeholder="https://api.example.com/v1"
                    >

                    <div
                        id="provider-endpoint-note"
                        class="provider-hint"
                    ></div>

                    <div class="provider-actions">
                        <button
                            id="provider-save"
                            class="primary"
                            type="button"
                        >
                            Save Provider
                        </button>

                        <button
                            id="provider-test"
                            type="button"
                        >
                            <span
                                id="provider-test-spinner"
                                class="provider-spinner hidden"
                                aria-hidden="true"
                            ></span>
                            <span id="provider-test-label">Test connection</span>
                        </button>

                        <button
                            id="provider-remove"
                            type="button"
                        >
                            Remove credentials
                        </button>
                    </div>

                    <div
                        id="provider-form-message"
                        class="provider-message"
                        role="status"
                        aria-live="polite"
                    ></div>

                    <a
                        id="provider-docs"
                        class="provider-docs hidden"
                        target="_blank"
                        rel="noreferrer"
                    >
                        Provider documentation
                    </a>
                </div>

                <div
                    id="provider-delete-dialog"
                    class="confirm-dialog hidden"
                    role="alertdialog"
                    aria-modal="true"
                    aria-labelledby="provider-delete-title"
                    aria-describedby="provider-delete-message"
                >
                    <div class="confirm-card">
                        <h2
                            id="provider-delete-title"
                            class="confirm-title"
                        >
                            Delete Provider
                        </h2>

                        <p
                            id="provider-delete-message"
                            class="confirm-message"
                        ></p>

                        <div
                            id="provider-delete-replacement-row"
                            class="confirm-field hidden"
                        >
                            <label
                                for="provider-delete-replacement"
                                class="confirm-label"
                            >
                                Switch the active provider to
                            </label>

                            <select
                                id="provider-delete-replacement"
                                class="provider-input"
                            ></select>

                            <div
                                id="provider-delete-replacement-note"
                                class="provider-hint"
                            ></div>
                        </div>

                        <div class="confirm-actions">
                            <button
                                id="provider-delete-cancel"
                                type="button"
                            >
                                Cancel
                            </button>

                            <button
                                id="provider-delete-confirm"
                                class="danger"
                                type="button"
                            >
                                Delete Provider
                            </button>
                        </div>
                    </div>
                </div>
            </div>

        </div>

        <!-- =====================================
             MESSAGES (PRD 7.3)
             ===================================== -->

        <main
            id="messages"
            class="messages"
        >

            <div class="message assistant welcome">

                <div class="welcome-title">
                    LocalSatur AI is ready.
                </div>

                <div class="welcome-text">
                    Ask about your code, plan an implementation, or run an agent task.

                    Switch modes above, choose a provider and model, and attach files for context.
                </div>

                <div class="welcome-actions">

                    <button
                        id="welcome-provider"
                        class="primary"
                        type="button"
                    >
                        Configure Provider
                    </button>

                    <button
                        id="welcome-models"
                        type="button"
                    >
                        Refresh Models
                    </button>

                </div>

            </div>

        </main>

        <!-- =====================================
             COMPOSER (PRD 7.7)
             ===================================== -->

        <footer
            id="composer"
            class="composer"
        >

            <div
                id="background-ops-bar"
                class="background-ops-bar hidden"
                aria-live="polite"
            >
                <div id="background-ops-summary" class="background-ops-summary"></div>
                <div id="background-ops-actions" class="background-ops-actions"></div>
            </div>

            <div
                id="execution-bar"
                class="execution-bar hidden"
                aria-live="polite"
            >
                <div class="execution-info">
                    <span
                        id="execution-label"
                        class="execution-label"
                    ></span>
                    <span
                        id="execution-detail"
                        class="execution-detail"
                    ></span>
                </div>

                <label class="execution-toggle">
                    <input
                        id="auto-continuation"
                        type="checkbox"
                        checked
                    />
                    Auto-continue
                </label>

                <button
                    id="resume-checkpoint"
                    class="primary"
                    type="button"
                >
                    Resume
                </button>

                <button
                    id="execution-settings"
                    type="button"
                >
                    Limits
                </button>
            </div>

            <div class="attachment-zone">

                <div
                    id="attachment-list"
                    class="attachment-list"
                >
                </div>

                <div
                    id="attachment-warning"
                    class="attachment-warning hidden"
                    role="status"
                    aria-live="polite"
                ></div>

                <textarea
                    id="input"
                    placeholder="Ask LocalSatur AI about your code... (Enter to send, Shift+Enter for a new line)"
                    aria-label="Prompt input"
                ></textarea>

                <div class="composer-row">

                    <button
                        id="attach"
                        class="attachment-plus"
                        type="button"
                        title="Add attachment"
                        aria-label="Add attachment"
                        aria-expanded="false"
                        aria-haspopup="menu"
                    >
                        +
                    </button>

                    <span class="attachment-hint">
                        Text/code up to 1 MB, images up to 4 MB. Image attachments are always allowed; vision-capable models can analyze them.
                    </span>

                    <span class="composer-spacer"></span>

                    <div class="quick-settings-wrap">
                        <button
                            id="quick-settings-button"
                            type="button"
                            title="Quick settings"
                            aria-label="Quick settings"
                            aria-haspopup="dialog"
                            aria-expanded="false"
                            aria-controls="quick-settings-menu"
                        >
                            ⚙
                        </button>

                        <div
                            id="quick-settings-menu"
                            class="quick-settings-menu hidden"
                            role="dialog"
                            aria-label="Quick settings"
                        >
                            <button class="quick-settings-item" type="button" id="qs-open-api-keys">
                                <span class="qs-icon" aria-hidden="true">🔑</span>
                                <span class="qs-label">API Keys</span>
                                <span class="qs-arrow" aria-hidden="true">›</span>
                            </button>
                            <button class="quick-settings-item" type="button" id="qs-resume">
                                <span class="qs-icon" aria-hidden="true">📁</span>
                                <span class="qs-label">Resume</span>
                                <span class="qs-arrow" aria-hidden="true">›</span>
                            </button>
                            <button class="quick-settings-item" type="button" id="qs-execution-settings">
                                <span class="qs-icon" aria-hidden="true">⚙️</span>
                                <span class="qs-label">Limits</span>
                                <span class="qs-arrow" aria-hidden="true">›</span>
                            </button>
                        </div>
                    </div>

                    <button
                        id="pause"
                        type="button"
                        disabled
                        title="Pause after the current step and save a resumable checkpoint"
                    >
                        Pause
                    </button>

                    <button
                        id="send"
                        class="primary"
                        type="button"
                    >
                        Send
                    </button>

                </div>

                <div
                    id="attachment-menu"
                    class="attachment-menu hidden"
                    role="menu"
                >

                    <button
                        id="upload-from-computer"
                        class="attachment-menu-item"
                        type="button"
                        role="menuitem"
                    >
                        <span aria-hidden="true">↑</span>
                        <span>Upload from computer</span>
                    </button>

                    <button
                        id="add-from-workspace"
                        class="attachment-menu-item"
                        type="button"
                        role="menuitem"
                    >
                        <span aria-hidden="true">⌂</span>
                        <span>Add from workspace</span>
                    </button>

                    <div class="attachment-menu-note">
                        Image attachments are always allowed. If the selected model does not support vision, the attached image may not be processed.
                    </div>

                </div>

                <input
                    id="file-input"
                    type="file"
                    multiple
                    hidden
                >

            </div>

        </footer>

    </div>

    <!-- =====================================
         WORKSPACE DASHBOARD (PRD 7.7)
         ===================================== -->

    <div
        id="workspace-dashboard"
        class="workspace-dashboard hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="workspace-dashboard-title"
    >

        <div class="workspace-dashboard-panel">

            <div class="workspace-dashboard-header">

                <div>
                    <div
                        id="workspace-dashboard-title"
                        class="workspace-dashboard-title"
                    >
                        Workspace Files
                    </div>

                    <div class="workspace-dashboard-subtitle">
                        Select files to add as attachments or move them to the Recycle Bin.
                    </div>
                </div>

                <button
                    id="workspace-dashboard-close"
                    class="icon"
                    type="button"
                    aria-label="Close workspace files"
                >
                    ×
                </button>

            </div>

            <input
                id="workspace-dashboard-search"
                class="workspace-dashboard-search"
                type="search"
                placeholder="Search workspace files..."
                aria-label="Search workspace files"
            >

            <div class="workspace-select-row">

                <label class="workspace-select-all-label">
                    <input
                        id="workspace-select-all"
                        type="checkbox"
                        aria-label="Select all shown files"
                    >
                    <span id="workspace-select-all-text">
                        Select all
                    </span>
                </label>

                <span class="workspace-select-actions">
                    <button
                        id="workspace-clear-selection"
                        class="workspace-link-button"
                        type="button"
                        disabled
                    >
                        Clear
                    </button>

                    <span class="workspace-select-hint">
                        Shift-click for a range
                    </span>
                </span>

            </div>

            <div
                id="workspace-file-list"
                class="workspace-file-list"
            >
                <div class="workspace-empty">Loading workspace files...</div>
            </div>

            <div class="workspace-dashboard-footer">

                <span
                    id="workspace-selection-count"
                    class="workspace-dashboard-subtitle"
                    role="status"
                    aria-live="polite"
                >
                    0 selected
                </span>

                <div class="workspace-dashboard-actions">

                    <button
                        id="workspace-add-selected"
                        type="button"
                    >
                        Add Selected
                    </button>

                    <button
                        id="workspace-delete-selected"
                        class="danger"
                        type="button"
                    >
                        Delete Selected
                    </button>

                </div>

            </div>

        </div>

    </div>

    <!-- Command Output Modal -->
    <div
        id="command-output-modal"
        class="workspace-dashboard hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="command-output-title"
    >
        <div class="workspace-dashboard-panel">
            <div class="workspace-dashboard-header">
                <div>
                    <div id="command-output-title" class="workspace-dashboard-title">
                        Command Output
                    </div>
                    <div id="command-output-meta" class="workspace-dashboard-subtitle"></div>
                </div>
                <button
                    id="command-output-close"
                    class="icon"
                    type="button"
                    aria-label="Close command output"
                >
                    ×
                </button>
            </div>
            <pre id="command-output-pre" class="cmd-output-pre"></pre>
        </div>
    </div>

    <script nonce="${nonce}" src="${markdownScriptUri}"></script>
    <script nonce="${nonce}">

        const vscode = acquireVsCodeApi();

        function randomUUID() {
            return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
                const r = (Math.random() * 16) | 0;
                const v = c === "x" ? r : (r & 0x3) | 0x8;
                return v.toString(16);
            });
        }

        const el = id => document.getElementById(id);

        const messages = el("messages");
        const input = el("input");
        const attachButton = el("attach");
        const fileInput = el("file-input");
        const uploadFromComputer = el("upload-from-computer");
        const addFromWorkspace = el("add-from-workspace");
        const attachmentMenu = el("attachment-menu");
        const attachmentList = el("attachment-list");
        const composer = el("composer");
        const sendButton = el("send");
        const pauseButton = el("pause");
        const backgroundOpsBar = el("background-ops-bar");
        const backgroundOpsSummary = el("background-ops-summary");
        const backgroundOpsActions = el("background-ops-actions");
        const commandOutputModal = el("command-output-modal");
        const commandOutputTitle = el("command-output-title");
        const commandOutputMeta = el("command-output-meta");
        const commandOutputPre = el("command-output-pre");
        const commandOutputClose = el("command-output-close");
        const executionBar = el("execution-bar");
        const executionLabel = el("execution-label");
        const executionDetail = el("execution-detail");
        const autoContinuationToggle = el("auto-continuation");
        const resumeCheckpointButton = el("resume-checkpoint");
        const executionSettingsButton = el("execution-settings");
        const status = el("status");
        const modeSelect = el("mode");
        const providerSelect = el("provider");
        const modelSelect = el("model");
        const capabilitiesElement = el("model-capabilities");
        const attachmentWarningElement = el("attachment-warning");
        const refreshModelsButton = el("refresh-models");
        const apiKeyButton = el("api-key-button");
        const mcpStatusElement = el("mcp-status");
        const newChatButton = el("new-chat");
        const sessionsButton = el("sessions-button");
        const sessionsPanel = el("sessions-panel");
        const sessionsList = el("sessions-list");
        const changedFilesButton = el("changed-files-button");
        const changedFilesPanel = el("changed-files-panel");
        const changedFilesList = el("changed-files-list");
        const welcomeProviderButton = el("welcome-provider");
        const welcomeModelsButton = el("welcome-models");

        // Provider Credentials directory.
        const providerDirectory = el("provider-directory");
        const providerDirectoryClose = el("provider-directory-close");
        const providerSearch = el("provider-search");
        const providerCategories = el("provider-categories");
        const providerAddCustom = el("provider-add-custom");
        const providerList = el("provider-list");
        const providerForm = el("provider-form");
        const providerFormBack = el("provider-form-back");
        const providerFormLogo = el("provider-form-logo");
        const providerFormName = el("provider-form-name");
        const providerFormIdentifier = el("provider-form-identifier");
        const providerFormDescription = el("provider-form-description");
        const providerNameLabel = el("provider-name-label");
        const providerName = el("provider-name");
        const providerModelLabel = el("provider-model-label");
        const providerModel = el("provider-model");
        const providerDescriptionLabel = el("provider-description-label");
        const providerDescriptionInput = el("provider-description-input");
        const providerEnabledRow = el("provider-enabled-row");
        const providerEnabled = el("provider-enabled");
        const providerKeyLabel = el("provider-key-label");
        const providerKeyRow = el("provider-key-row");
        const providerKey = el("provider-key");
        const providerKeyToggle = el("provider-key-toggle");
        const providerEndpointLabel = el("provider-endpoint-label");
        const providerEndpoint = el("provider-endpoint");
        const providerEndpointNote = el("provider-endpoint-note");
        const providerSave = el("provider-save");
        const providerTest = el("provider-test");
        const providerTestSpinner = el("provider-test-spinner");
        const providerTestLabel = el("provider-test-label");
        const providerRemove = el("provider-remove");
        const providerFormMessage = el("provider-form-message");
        const providerDocs = el("provider-docs");
        const providerDeleteDialog = el("provider-delete-dialog");
        const providerDeleteMessage = el("provider-delete-message");
        const providerDeleteReplacementRow = el(
            "provider-delete-replacement-row"
        );
        const providerDeleteReplacement = el(
            "provider-delete-replacement"
        );
        const providerDeleteReplacementNote = el(
            "provider-delete-replacement-note"
        );
        const providerDeleteCancel = el("provider-delete-cancel");
        const providerDeleteConfirm = el("provider-delete-confirm");

        let providerDirectoryProviders = [];
        let providerDirectoryCategories = [];
        let providerDirectoryCategory = "all";
        let providerDirectorySearch = "";
        let providerDirectorySelectedId = null;
        let providerDirectoryOpen = false;
        let providerDirectoryLoaded = false;
        let providerFormCreating = false;
        let providerFormBusy = false;
        let providerTestState = "idle";
        let providerTestRequestId = null;
        let providerTestTarget = null;
        let providerDeleteTargetId = null;
        let providerTestSequence = 0;

        const modeTabs = Array.from(document.querySelectorAll(".mode-tab"));

        // Agent permissions (PRD Scope B).
        const permissionsButton = el("permissions-button");
        const permissionsMenu = el("permissions-menu");
        const permissionsDot = el("permissions-dot");
        const permissionsLabel = el("permissions-label");
        const sandboxToggle = el("sandbox-toggle");
        const permissionsLearnMore = el("permissions-learn-more");
        const permissionItems = Array.from(
            document.querySelectorAll(".permissions-item")
        );

        let currentPermissionMode = "manual";
        let sandboxEnabled = false;

        // =========================================
        // INTEGRATIONS (REA)
        // =========================================

        const integrationsButton = el("integrations-button");
        const integrationsPanel = el("integrations-panel");
        const integrationsClose = el("integrations-close");
        const integrationsDot = el("integrations-dot");
        const reaToggle = el("rea-toggle");
        const reaVersion = el("rea-version");
        const reaInstalledBadge = el("rea-installed-badge");
        const reaStateBadge = el("rea-state-badge");
        const reaError = el("rea-error");
        const reaUseInChat = el("rea-use-in-chat");
        const reaPhpOption = el("rea-php-option");
        const reaPhpImplementation = el("rea-php-implementation");
        const reaManage = el("rea-manage");
        const reaConfigure = el("rea-configure");
        const reaDocs = el("rea-docs");
        const reaProviderNote = el("rea-provider-note");
        const phpToggle = el("php-toggle");
        const phpVersion = el("php-version");
        const phpInstalledBadge = el("php-installed-badge");
        const phpStateBadge = el("php-state-badge");
        const phpError = el("php-error");
        const phpUseInChat = el("php-use-in-chat");
        const phpRestart = el("php-restart");
        const phpConfigure = el("php-configure");
        const phpDocs = el("php-docs");
        const phpProviderNote = el("php-provider-note");
        const opencodeIntegration = el("opencode-integration");
        const mcpIntegration = el("mcp-integration");

        let reaStatus = null;
        let reaProvider = null;
        let phpStatus = null;
        let phpProvider = null;

        const reaStateLabels = {
            "disabled": "Disabled",
            "not-installed": "Not Installed",
            "runtime-unsupported": "Runtime Unsupported",
            "installing": "Installing",
            "starting": "Starting",
            "connected": "Connected",
            "disconnected": "Disconnected",
            "error": "Error"
        };

        const phpStateLabels = {
            "disabled": "Disabled",
            "php-missing": "PHP Not Found",
            "starting": "Starting",
            "connected": "Connected",
            "disconnected": "Disconnected",
            "error": "Error"
        };

        function refreshIntegrationDot() {
            const statuses = [reaStatus, phpStatus].filter(Boolean);

            if (statuses.some(status => status.connected === true)) {
                integrationsDot.className = "integration-dot connected";
            } else if (statuses.some(status =>
                status.state === "error" ||
                status.state === "runtime-unsupported" ||
                status.state === "php-missing"
            )) {
                integrationsDot.className = "integration-dot error";
            } else if (statuses.some(status =>
                status.enabled === true ||
                status.busy === true ||
                status.state === "installing" ||
                status.state === "starting"
            )) {
                integrationsDot.className = "integration-dot pending";
            } else {
                integrationsDot.className = "integration-dot";
            }
        }

        function setBadge(element, text, tone, title) {
            element.textContent = text;
            element.className = "badge" + (tone ? " " + tone : "");
            if (title) {
                element.title = title;
            } else {
                element.removeAttribute("title");
            }
        }

        function renderReaStatus(status, provider) {
            reaStatus = status || null;
            reaProvider = provider || null;

            if (!status) {
                refreshIntegrationDot();
                reaToggle.checked = false;
                reaToggle.disabled = true;
                reaUseInChat.checked = false;
                reaUseInChat.disabled = true;
                reaPhpImplementation.checked = false;
                reaPhpImplementation.disabled = true;
                reaPhpOption.classList.add("unavailable");
                reaVersion.textContent = "REA unavailable · MCP";
                setBadge(reaInstalledBadge, "Not Installed", "");
                setBadge(reaStateBadge, "Unavailable", "error");
                reaError.textContent = "The REA integration service is unavailable.";
                reaError.classList.remove("hidden");
                reaManage.textContent = "Manage REA";
                reaManage.disabled = true;
                return;
            }

            const state = status.state || "disabled";
            const busy = status.busy === true ||
                state === "installing" ||
                state === "starting";

            reaVersion.textContent =
                "REA v" + (status.desiredVersion || "6.9.0") +
                (status.installedVersion && status.installedVersion !== status.desiredVersion
                    ? " (installed v" + status.installedVersion + ")"
                    : "") +
                " · MCP";

            reaToggle.checked = status.enabled === true;
            reaToggle.disabled = busy;

            reaUseInChat.checked = status.useInChat === true;
            reaUseInChat.disabled = busy || status.installed !== true;

            reaPhpImplementation.checked =
                status.phpImplementation !== false;
            reaPhpImplementation.disabled =
                busy || status.connected !== true;
            reaPhpOption.classList.toggle(
                "unavailable",
                reaPhpImplementation.disabled
            );

            setBadge(
                reaInstalledBadge,
                status.installed ? "Installed" : "Not Installed",
                status.installed ? "ok" : "",
                status.installationPath
                    ? "Path: " + status.installationPath
                    : "Install with the Manage button"
            );

            let tone = "";
            if (state === "connected") {
                tone = "ok";
            } else if (state === "error" || state === "runtime-unsupported") {
                tone = "error";
            } else if (busy) {
                tone = "info";
            } else if (state === "disconnected" || state === "not-installed") {
                tone = "warn";
            }

            setBadge(
                reaStateBadge,
                state === "connected" && status.toolCount
                    ? (reaStateLabels[state] || state) + " · " + status.toolCount + " tools"
                    : (reaStateLabels[state] || state),
                tone
            );

            if (status.error) {
                reaError.textContent = status.error;
                reaError.classList.remove("hidden");
            } else {
                reaError.textContent = "";
                reaError.classList.add("hidden");
            }

            if (busy) {
                reaManage.textContent =
                    state === "installing" ? "Installing..." : "Starting...";
                reaManage.disabled = true;
            } else if (!status.installed) {
                reaManage.textContent = "Install REA";
                reaManage.disabled = false;
            } else if (state === "connected") {
                reaManage.textContent = "Restart";
                reaManage.disabled = false;
            } else {
                reaManage.textContent = "Reconnect";
                reaManage.disabled = false;
            }

            refreshIntegrationDot();

            const delegated = provider && provider.delegated === true;

            if (delegated && (status.enabled || status.connected)) {
                reaProviderNote.textContent =
                    "The OpenCode CLI runs its own agent and cannot consume REA tools. " +
                    "Switch to Ollama or an OpenAI-compatible provider to use REA in chat.";
                reaProviderNote.classList.remove("hidden");
            } else if (status.connected && status.toolCount > 0) {
                reaProviderNote.textContent =
                    "REA tools are available to the Agent in this conversation.";
                reaProviderNote.classList.remove("hidden");
            } else {
                reaProviderNote.textContent = "";
                reaProviderNote.classList.add("hidden");
            }

            if (!status.nodeSupported && status.installed) {
                reaInstalledBadge.title =
                    "Launcher Node.js " + (status.runtimeNodeVersion || status.hostNodeVersion) +
                    " does not satisfy " + status.requiredNodeRange;
            }
        }

        function renderPhpStatus(status, provider) {
            phpStatus = status || null;
            phpProvider = provider || null;

            if (!status) {
                refreshIntegrationDot();
                phpToggle.checked = false;
                phpToggle.disabled = true;
                phpUseInChat.checked = false;
                phpUseInChat.disabled = true;
                phpVersion.textContent = "PHP Analyzer + MCP";
                setBadge(phpInstalledBadge, "PHP Not Detected", "error");
                setBadge(phpStateBadge, "Unavailable", "error");
                phpError.textContent = "The PHP integration service is unavailable.";
                phpError.classList.remove("hidden");
                phpRestart.textContent = "Restart";
                phpRestart.disabled = true;
                phpProviderNote.textContent = "";
                phpProviderNote.classList.add("hidden");
                return;
            }

            const state = status.state || "disabled";
            const busy = status.busy === true || state === "starting";

            phpVersion.textContent =
                "PHP Analyzer + MCP" +
                (status.phpVersion ? " · PHP " + status.phpVersion : "");

            phpToggle.checked = status.enabled === true;
            phpToggle.disabled = busy;

            phpUseInChat.checked = status.useInChat === true;
            phpUseInChat.disabled = busy || status.installed !== true;

            setBadge(
                phpInstalledBadge,
                status.installed ? "Installed" : "PHP Not Detected",
                status.installed ? "ok" : "error",
                status.installed
                    ? "PHP " + (status.phpVersion || "") +
                      (status.phpPath ? " at " + status.phpPath : "") +
                      (status.composerInstalled
                          ? " · Composer " + (status.composerVersion || "detected")
                          : " · Composer not found (optional)")
                    : "Set localsatur.php.phpPath or install PHP"
            );

            let tone = "";
            if (state === "connected") {
                tone = "ok";
            } else if (state === "error" || state === "php-missing") {
                tone = "error";
            } else if (busy) {
                tone = "info";
            } else if (state === "disconnected") {
                tone = "warn";
            }

            setBadge(
                phpStateBadge,
                state === "connected" && status.toolCount
                    ? (phpStateLabels[state] || state) + " · " + status.toolCount + " tools"
                    : (phpStateLabels[state] || state),
                tone
            );

            if (status.error) {
                phpError.textContent = status.error;
                phpError.classList.remove("hidden");
            } else {
                phpError.textContent = "";
                phpError.classList.add("hidden");
            }

            if (busy) {
                phpRestart.textContent = "Starting...";
                phpRestart.disabled = true;
            } else if (status.connected) {
                phpRestart.textContent = "Restart";
                phpRestart.disabled = false;
            } else {
                phpRestart.textContent = "Reconnect";
                phpRestart.disabled = false;
            }

            refreshIntegrationDot();

            const delegated = provider && provider.delegated === true;

            if (delegated && (status.enabled || status.connected)) {
                phpProviderNote.textContent =
                    "The OpenCode CLI runs its own agent and cannot consume PHP tools. " +
                    "Switch to Ollama or an OpenAI-compatible provider to use PHP analysis in chat.";
                phpProviderNote.classList.remove("hidden");
            } else if (status.connected && status.toolCount > 0) {
                phpProviderNote.textContent =
                    "PHP analysis tools are available to the Agent in this conversation.";
                phpProviderNote.classList.remove("hidden");
            } else if (!status.composerInstalled && status.enabled) {
                phpProviderNote.textContent =
                    "Composer was not found. PHP analysis still works, but dependency discovery is limited to composer.json and composer.lock.";
                phpProviderNote.classList.remove("hidden");
            } else {
                phpProviderNote.textContent = "";
                phpProviderNote.classList.add("hidden");
            }
        }

        function setIntegrationsOpen(open) {
            integrationsPanel.classList.toggle("hidden", !open);
            integrationsButton.setAttribute("aria-expanded", String(open));

            if (open) {
                setTimeout(() => integrationsClose.focus(), 0);
            }
        }

        integrationsButton.addEventListener("click", event => {
            event.stopPropagation();
            setIntegrationsOpen(integrationsPanel.classList.contains("hidden"));
        });

        integrationsClose.addEventListener("click", () => {
            setIntegrationsOpen(false);
            integrationsButton.focus();
        });

        document.addEventListener("click", event => {
            if (
                !integrationsPanel.classList.contains("hidden") &&
                !integrationsPanel.contains(event.target) &&
                !integrationsButton.contains(event.target)
            ) {
                setIntegrationsOpen(false);
            }
        });

        document.addEventListener("keydown", event => {
            if (event.key === "Escape" && !integrationsPanel.classList.contains("hidden")) {
                setIntegrationsOpen(false);
                integrationsButton.focus();
            }
        });

        // =========================================
        // QUICK SETTINGS (PRD R9)
        // =========================================

        const quickSettingsButton = el("quick-settings-button");
        const quickSettingsMenu = el("quick-settings-menu");
        const qsApiKeys = el("qs-open-api-keys");
        const qsResume = el("qs-resume");
        const qsExecutionSettings = el("qs-execution-settings");

        let quickSettingsOpen = false;

        const setQuickSettingsOpen = (open) => {
            quickSettingsOpen = open;
            if (open) {
                quickSettingsMenu.classList.remove("hidden");
                quickSettingsButton.setAttribute("aria-expanded", "true");
            } else {
                quickSettingsMenu.classList.add("hidden");
                quickSettingsButton.setAttribute("aria-expanded", "false");
            }
        };

        quickSettingsButton.addEventListener("click", event => {
            event.stopPropagation();
            setQuickSettingsOpen(!quickSettingsOpen);
            if (!quickSettingsMenu.classList.contains("hidden")) {
                setTimeout(() => {
                    (document.activeElement)?.blur();
                    qsApiKeys?.focus();
                }, 0);
            }
        });

        document.addEventListener("click", event => {
            if (
                !quickSettingsMenu.classList.contains("hidden") &&
                !quickSettingsMenu.contains(event.target) &&
                !quickSettingsButton.contains(event.target)
            ) {
                setQuickSettingsOpen(false);
            }
        });

        document.addEventListener("keydown", event => {
            if (event.key === "Escape" && !quickSettingsMenu.classList.contains("hidden")) {
                setQuickSettingsOpen(false);
                quickSettingsButton.focus();
            }
        });

        qsApiKeys.addEventListener("click", () => {
            setQuickSettingsOpen(false);
            openProviderDirectoryPanel();
        });

        qsResume.addEventListener("click", () => {
            setQuickSettingsOpen(false);
            vscode.postMessage({ type: "resumeCheckpoint" });
        });

        qsExecutionSettings.addEventListener("click", () => {
            setQuickSettingsOpen(false);
            vscode.postMessage({ type: "configureExecution" });
        });

        reaToggle.addEventListener("change", () => {
            if (!reaStatus) {
                return;
            }

            reaToggle.disabled = true;
            vscode.postMessage({
                type: "reaSetEnabled",
                enabled: reaToggle.checked
            });
        });

        reaUseInChat.addEventListener("change", () => {
            if (!reaStatus) {
                return;
            }

            vscode.postMessage({
                type: "reaSetUseInChat",
                useInChat: reaUseInChat.checked
            });
        });

        reaPhpImplementation.addEventListener("change", () => {
            if (!reaStatus) {
                return;
            }

            vscode.postMessage({
                type: "reaSetPhpImplementation",
                phpImplementation: reaPhpImplementation.checked
            });
        });

        reaManage.addEventListener("click", () => {
            if (!reaStatus) {
                return;
            }

            reaManage.disabled = true;

            vscode.postMessage({
                type: reaStatus.installed
                    ? "reaReconnect"
                    : "reaInstall"
            });
        });

        reaConfigure.addEventListener("click", () => {
            vscode.postMessage({ type: "reaOpenSettings" });
        });

        reaDocs.addEventListener("click", () => {
            vscode.postMessage({ type: "reaOpenDocs" });
        });

        phpToggle.addEventListener("change", () => {
            if (!phpStatus) {
                return;
            }

            phpToggle.disabled = true;
            vscode.postMessage({
                type: "phpSetEnabled",
                enabled: phpToggle.checked
            });
        });

        phpUseInChat.addEventListener("change", () => {
            if (!phpStatus) {
                return;
            }

            vscode.postMessage({
                type: "phpSetUseInChat",
                useInChat: phpUseInChat.checked
            });
        });

        phpRestart.addEventListener("click", () => {
            if (!phpStatus) {
                return;
            }

            phpRestart.disabled = true;
            vscode.postMessage({ type: "phpRestart" });
        });

        phpConfigure.addEventListener("click", () => {
            vscode.postMessage({ type: "phpOpenSettings" });
        });

        phpDocs.addEventListener("click", () => {
            vscode.postMessage({ type: "phpOpenDocs" });
        });

        opencodeIntegration.addEventListener("click", () => {
            openProviderDirectoryPanel("opencode");
        });

        mcpIntegration.addEventListener("click", () => {
            vscode.postMessage({ type: "openMcpSettings" });
        });

        // =========================================
        // CHANGED FILES (PRD FR-011)
        // =========================================

        let changedFiles = [];

        function formatChangedTime(timestamp) {
            return new Date(timestamp).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit"
            });
        }

        function renderChangedFiles() {
            changedFilesList.innerHTML = "";

            if (changedFiles.length === 0) {
                changedFilesButton.classList.add("hidden");
                changedFilesPanel.classList.add("hidden");
                changedFilesButton.setAttribute("aria-expanded", "false");
                return;
            }

            changedFilesButton.classList.remove("hidden");
            changedFilesButton.textContent = "Changes (" + changedFiles.length + ")";

            changedFiles.forEach(entry => {
                const row = document.createElement("button");
                row.type = "button";
                row.className = "changes-row";
                row.title = "Open " + (entry.operation === "rename" ? entry.targetPath : entry.path);

                const op = document.createElement("span");
                op.className = "changes-op op-" + entry.operation;
                op.textContent = entry.operation;
                row.appendChild(op);

                const pathLabel = document.createElement("span");
                pathLabel.className = "changes-path";
                pathLabel.textContent =
                    entry.operation === "rename"
                        ? entry.path + " → " + entry.targetPath
                        : entry.path;
                row.appendChild(pathLabel);

                const time = document.createElement("span");
                time.className = "changes-time";
                time.textContent = formatChangedTime(entry.timestamp);
                row.appendChild(time);

                row.addEventListener("click", () => {
                    vscode.postMessage({
                        type: "revealFile",
                        path: entry.operation === "rename" ? entry.targetPath : entry.path
                    });
                });

                changedFilesList.appendChild(row);
            });
        }

        changedFilesButton.addEventListener("click", () => {
            const hidden = changedFilesPanel.classList.toggle("hidden");
            changedFilesButton.setAttribute("aria-expanded", String(!hidden));
        });

        // =========================================
        // SESSIONS (PRD FR-012)
        // =========================================

        let sessionSummaries = [];

        let activeSessionId = "";

        function formatSessionAge(timestamp) {
            const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60000));

            if (minutes < 1) {
                return "now";
            }

            if (minutes < 60) {
                return minutes + "m";
            }

            const hours = Math.round(minutes / 60);

            if (hours < 24) {
                return hours + "h";
            }

            return Math.round(hours / 24) + "d";
        }

        function renderSessions() {
            sessionsList.innerHTML = "";

            sessionSummaries.forEach(session => {
                const row = document.createElement("div");
                row.className = "session-row" + (session.id === activeSessionId ? " active" : "");

                const title = document.createElement("button");
                title.type = "button";
                title.className = "session-title";
                title.textContent = session.title;
                title.title = "Switch to this session";
                title.addEventListener("click", () => {
                    if (session.id === activeSessionId || chatRunning) {
                        return;
                    }

                    vscode.postMessage({
                        type: "switchSession",
                        id: session.id
                    });
                });

                const meta = document.createElement("span");
                meta.className = "session-meta";
                meta.textContent =
                    session.messageCount + " msg · " + formatSessionAge(session.updatedAt);

                const remove = document.createElement("button");
                remove.type = "button";
                remove.className = "session-delete";
                remove.textContent = "×";
                remove.title = "Delete session";
                remove.setAttribute("aria-label", "Delete session: " + session.title);
                remove.addEventListener("click", () => {
                    vscode.postMessage({
                        type: "deleteSession",
                        id: session.id
                    });
                });

                row.appendChild(title);
                row.appendChild(meta);
                row.appendChild(remove);
                sessionsList.appendChild(row);
            });
        }

        function applySessions(sessions, newActiveSessionId) {
            sessionSummaries = Array.isArray(sessions) ? sessions : [];
            activeSessionId = typeof newActiveSessionId === "string" ? newActiveSessionId : "";
            renderSessions();
        }

        sessionsButton.addEventListener("click", () => {
            const hidden = sessionsPanel.classList.toggle("hidden");
            sessionsButton.setAttribute("aria-expanded", String(!hidden));
        });

        function applyChangedFiles(list) {
            changedFiles = Array.isArray(list) ? list : [];
            renderChangedFiles();
        }

        // =========================================
        // STATUS (PRD 5.1: real state, colour-coded)
        // =========================================

        function statusClass(value) {
            const text = String(value || "");

            if (/error|fail|not allowed|not a text|too large|could not/i.test(text)) {
                return "status error";
            }

            if (/cancel|loading|thinking|generating|switching|preparing|running|waiting for|connecting|receiving/i.test(text)) {
                return "status busy";
            }

            /*
             * Check before the "complete" rule: "Incomplete" must not
             * be coloured like a success. Budget/loop/verification stops
             * are attention states, not failures or successes.
             */
            if (/incomplete|not finished|awaiting approval|waiting for your approval|blocked|paused|stopped at|recovery/i.test(text)) {
                return "status warn";
            }

            if (/complete|ready|connected|applied|copied|deleted|renamed/i.test(text)) {
                return "status ok";
            }

            if (/requires|no models|unknown|not found|not support|iteration limit/i.test(text)) {
                return "status warn";
            }

            return "status";
        }

        function isTerminalStatus(value) {
            const text = String(value || "");

            return (
                text === "Completed" ||
                text === "Canceled" ||
                text === "Cancelled" ||
                text === "Error" ||
                text === "Failed" ||
                text === "Paused" ||
                text === "Blocked" ||
                /^Paused\b/.test(text) ||
                /^Blocked\b/.test(text) ||
                text.startsWith("Stopped at") ||
                text.startsWith("Not finished") ||
                text.startsWith("Waiting for your approval") ||
                text.startsWith("The provider reported") ||
                text.startsWith("A tool failed") ||
                text.startsWith("The task is blocked") ||
                text.startsWith("Paused after repeated steps") ||
                text.startsWith("The provider timed out") ||
                text.startsWith("Request canceled")
            );
        }

        function setStatus(value) {
            status.textContent = value;
            status.className = statusClass(value);
            status.title = value;
        }

        function setRunning(running) {
            chatRunning = running;
            sendButton.disabled = false;
            sendButton.textContent = running ? "Stop" : "Send";
            sendButton.title = running ? "Stop the current response" : "Send message";
            sendButton.setAttribute("aria-label", sendButton.title);
            sendButton.classList.toggle("running", running);
            pauseButton.disabled = !running;

            /*
             * The elapsed-time clock follows the running state so a
             * hard stop, error, or terminal status always freezes it
             * even when no further executionState message arrives.
             */
            if (!running) {
                stopElapsedTimer();
                wasRunning = false;
            }

            /*
             * Session changes are rejected by the extension while a
             * run is active; reflect that in the UI instead of letting
             * the user click into an error.
             */
            newChatButton.disabled = running;

            sessionsList
                .querySelectorAll(".session-delete")
                .forEach(button => {
                    button.disabled = running;
                });

            if (running) {
                resumeCheckpointButton.disabled = true;
            }
        }

        function formatExecutionUsage(usage) {
            if (!usage) {
                return "";
            }

            const parts = [];

            if (usage.tokensKnown) {
                parts.push(
                    Math.round(usage.totalTokens || 0) + " tokens"
                );
            }

            if (usage.costKnown) {
                parts.push(
                    "$" + Number(usage.costUsd || 0).toFixed(4)
                );
            }

            return parts.join(", ");
        }

        /**
         * Render live execution/checkpoint state from the extension's
         * executionState message. Shows run status, iteration count,
         * unlimited-execution state, context usage, checkpoint status,
         * completed/outstanding requirements and recovery activity.
         * Resume stays disabled while a run is active.
         */
        function renderExecutionState(state) {
            lastExecutionState = state || null;

            const checkpoint = state && state.checkpoint;
            const autoContinuation =
                !state || state.autoContinuation !== false;
            const execution = state && state.execution;
            const running = Boolean(
                (state && state.running) ||
                (execution && execution.running)
            );
            const unlimited = Boolean(
                (execution && execution.unlimited) ||
                (state && state.unlimitedIterations) ||
                (execution && execution.maxIterations === 0) ||
                (state && state.maxIterations === 0)
            );
            const maxIterations =
                (execution && execution.maxIterations) ||
                (state && state.maxIterations) ||
                0;

            /*
             * Elapsed-time tracking. The wall clock starts when a run
             * transitions to running and freezes when it ends, so the
             * user always sees how long the task has taken. Detecting
             * the transition (rather than a zero timestamp) also resets
             * the clock correctly for resumed checkpoints.
             */
            if (running) {
                if (!wasRunning) {
                    runStartedAt = Date.now();
                }

                if (!elapsedTimer) {
                    elapsedTimer = setInterval(() => {
                        renderExecutionState(lastExecutionState);
                    }, 1000);
                }
            } else {
                stopElapsedTimer();
            }

            wasRunning = running;

            autoContinuationToggle.checked = autoContinuation;
            executionBar.classList.remove("hidden");
            executionBar.classList.toggle("running", running);

            if (running && execution) {
                const iteration = execution.iteration || 0;

                executionLabel.textContent =
                    "Running · iteration " +
                    iteration +
                    (unlimited ? " (unlimited)" : " / " + maxIterations);

                const parts = [
                    unlimited
                        ? "Unlimited execution"
                        : (execution.iterationsUsed || 0) +
                          " iteration(s) used of " +
                          maxIterations
                ];

                const elapsed = elapsedSeconds();

                if (elapsed > 0) {
                    parts.push("running for " + formatElapsed(elapsed * 1000));
                }

                const usageText = formatExecutionUsage(execution.usage);
                if (usageText) {
                    parts.push(usageText);
                }

                if (execution.tokenBudget > 0) {
                    parts.push("token budget " + execution.tokenBudget);
                }

                if (execution.costBudgetUsd > 0) {
                    parts.push("cost budget $" + execution.costBudgetUsd);
                }

                if (execution.contextUsage) {
                    parts.push("context " + execution.contextUsage.percent + "%");
                }

                if (execution.requirements && execution.requirements.total > 0) {
                    parts.push(
                        "requirements " +
                            execution.requirements.completed +
                            " done / " +
                            execution.requirements.outstanding +
                            " outstanding"
                    );
                }

                const snapshot = latestSnapshot;
                const warnings = [];
                const titleLines = [];

                if (snapshot) {
                    const toolCalls =
                        typeof snapshot.toolCalls === "number"
                            ? snapshot.toolCalls
                            : 0;
                    const dupes =
                        typeof snapshot.duplicateCallsAvoided === "number"
                            ? snapshot.duplicateCallsAvoided
                            : 0;

                    if (toolCalls > 0) {
                        parts.push(
                            toolCalls +
                                " tool call(s)" +
                                (dupes > 0
                                    ? ", " + dupes + " duplicate(s) avoided"
                                    : "")
                        );
                    }

                    const filesInspected = Array.isArray(snapshot.filesInspected)
                        ? snapshot.filesInspected
                        : [];
                    const filesModified = Array.isArray(snapshot.filesModified)
                        ? snapshot.filesModified
                        : [];

                    if (filesInspected.length > 0) {
                        parts.push(
                            filesInspected.length + " file(s) inspected"
                        );

                        titleLines.push(
                            "Inspected: " +
                                filesInspected
                                    .map(file =>
                                        typeof file.path === "string"
                                            ? file.path
                                            : ""
                                    )
                                    .filter(Boolean)
                                    .slice(0, 8)
                                    .join(", ")
                        );
                    }

                    if (filesModified.length > 0) {
                        parts.push(
                            filesModified.length + " file(s) modified"
                        );

                        titleLines.push(
                            "Modified: " +
                                filesModified
                                    .filter(file => typeof file === "string")
                                    .slice(0, 8)
                                    .join(", ")
                        );
                    }

                    const completed = Array.isArray(snapshot.completedSubtasks)
                        ? snapshot.completedSubtasks
                        : [];
                    const pending = Array.isArray(snapshot.pendingSubtasks)
                        ? snapshot.pendingSubtasks
                        : [];

                    if (pending.length > 0) {
                        parts.push(pending.length + " pending operation(s)");
                    }

                    if (completed.length > 0) {
                        parts.push(
                            completed.length + " operation(s) completed"
                        );
                    }

                    if (snapshot.lastSuccessfulOperation) {
                        parts.push(
                            "last success: " +
                                snapshot.lastSuccessfulOperation
                        );
                    }

                    if (dupes > 0) {
                        warnings.push(
                            dupes +
                                " repeated tool call(s) were skipped"
                        );
                    }

                    const failed = Array.isArray(snapshot.failedOperations)
                        ? snapshot.failedOperations
                        : [];
                    const errors = Array.isArray(snapshot.outstandingErrors)
                        ? snapshot.outstandingErrors
                        : [];

                    if (failed.length > 0) {
                        warnings.push(
                            failed.length +
                                " operation(s) failed: " +
                                failed.join("; ")
                        );
                    }

                    if (errors.length > 0) {
                        warnings.push(
                            errors.length +
                                " unresolved error(s): " +
                                errors.join("; ")
                        );
                    }
                }

                if (
                    execution.recovery &&
                    execution.recovery.attempts > 0
                ) {
                    parts.push(
                        "recovery " +
                            execution.recovery.attempts +
                            " attempt(s)"
                    );

                    if (execution.recovery.lastReason) {
                        warnings.push(
                            "stalled execution: " +
                                execution.recovery.lastReason
                        );
                    }
                }

                if (warnings.length > 0) {
                    parts.push("⚠ " + warnings.length + " warning(s)");
                }

                if (execution.checkpoint) {
                    parts.push("checkpoint " + execution.checkpoint.status);
                }

                parts.push("Stop available to end the run manually");

                executionDetail.textContent = parts.join(" · ");

                if (
                    execution.recovery &&
                    execution.recovery.lastAction
                ) {
                    titleLines.push(
                        "Recovery: " +
                            execution.recovery.lastAction
                    );
                }

                titleLines.push(...warnings);

                executionDetail.title =
                    titleLines.join("\\n");
                resumeCheckpointButton.disabled = true;
                return;
            }

            if (!checkpoint) {
                const parts = [
                    unlimited
                        ? "Unlimited execution (no iteration ceiling)"
                        : maxIterations + " iteration(s) per round"
                ];

                if (state && state.tokenBudget > 0) {
                    parts.push("token budget " + state.tokenBudget);
                }

                if (state && state.costBudgetUsd > 0) {
                    parts.push("cost budget $" + state.costBudgetUsd);
                }

                if (execution && execution.contextUsage) {
                    parts.push("context " + execution.contextUsage.percent + "%");
                }

                if (
                    execution &&
                    execution.requirements &&
                    execution.requirements.total > 0
                ) {
                    parts.push(
                        "requirements " +
                            execution.requirements.completed +
                            " done / " +
                            execution.requirements.outstanding +
                            " outstanding"
                    );
                }

                if (execution && execution.recovery && execution.recovery.attempts > 0) {
                    parts.push(
                        "recovery " +
                            execution.recovery.attempts +
                            " attempt(s)"
                    );
                }

                if (autoContinuation) {
                    parts.push("automatic continuation configured");
                }

                executionLabel.textContent = "Execution controls";
                executionDetail.textContent = parts.join(" · ");
                executionDetail.title = "";
                resumeCheckpointButton.disabled = true;
                return;
            }

            executionLabel.textContent = checkpoint.status === "paused"
                ? "Paused checkpoint available"
                : checkpoint.status === "blocked"
                  ? "Task blocked - checkpoint saved"
                  : "Incomplete task checkpoint available";

            const parts = [
                checkpoint.objective,
                checkpoint.stage ? "stage: " + checkpoint.stage : "",
                (checkpoint.pendingSubtasksCount || 0) + " pending subtask(s)"
            ];

            if (checkpoint.requirementsTotal > 0) {
                parts.push(
                    checkpoint.requirementsCompleted +
                        "/" +
                        checkpoint.requirementsTotal +
                        " requirements done"
                );
            }

            if (checkpoint.requirementsOutstanding > 0) {
                parts.push(
                    checkpoint.requirementsOutstanding + " outstanding"
                );
            }

            if (checkpoint.currentPlan) {
                parts.push("plan saved");
            }

            parts.push(
                unlimited
                    ? "unlimited execution"
                    : maxIterations + " iteration(s) per round"
            );

            if (execution && execution.contextUsage) {
                parts.push("context " + execution.contextUsage.percent + "%");
            }

            if (execution && execution.recovery && execution.recovery.attempts > 0) {
                parts.push(
                    "recovery " +
                        execution.recovery.attempts +
                        " attempt(s)"
                );
            }

            executionDetail.textContent = parts
                .filter(Boolean)
                .join(" · ");

            executionDetail.title = checkpoint.nextInstruction || "";
            resumeCheckpointButton.disabled = running;
        }

        // =========================================
        // MODE NAVIGATION (PRD 7.1, FR-002)
        // =========================================

        function syncModeTabs() {
            modeTabs.forEach(tab => {
                const active = tab.getAttribute("data-mode") === modeSelect.value;

                tab.classList.toggle("active", active);
                tab.setAttribute("aria-selected", String(active));
            });
        }

        modeTabs.forEach(tab => {
            tab.addEventListener("click", () => {
                const target = tab.getAttribute("data-mode");

                if (!target || modeSelect.value === target) {
                    return;
                }

                modeSelect.value = target;
                syncModeTabs();
                modeSelect.dispatchEvent(new Event("change"));
            });
        });

        // =========================================
        // AGENT PERMISSIONS (PRD Scope B, 4.2)
        // =========================================

        function permissionDisplayName(mode) {
            switch (mode) {
                case "assisted":
                    return "Assisted";
                case "allow-all":
                    return "Allow All";
                default:
                    return "Manual";
            }
        }

        function syncPermissionMenu() {
            permissionItems.forEach(item => {
                const active =
                    item.getAttribute("data-permission") ===
                    currentPermissionMode;

                item.classList.toggle("active", active);
                item.setAttribute(
                    "aria-checked",
                    String(active)
                );
            });

            permissionsLabel.textContent =
                permissionDisplayName(currentPermissionMode);

            permissionsDot.className =
                "permissions-dot " + currentPermissionMode;

            sandboxToggle.checked = sandboxEnabled;
        }

        function setPermissionState(mode, sandbox) {
            currentPermissionMode =
                mode === "assisted" || mode === "allow-all"
                    ? mode
                    : "manual";

            sandboxEnabled = sandbox === true;
            syncPermissionMenu();
        }

        function togglePermissionsMenu() {
            const hidden = permissionsMenu.classList.contains("hidden");

            permissionsMenu.classList.toggle("hidden", !hidden);
            permissionsButton.setAttribute(
                "aria-expanded",
                String(hidden)
            );
        }

        permissionsButton.addEventListener("click", event => {
            event.stopPropagation();
            togglePermissionsMenu();
        });

        document.addEventListener("click", event => {
            if (
                !permissionsMenu.classList.contains("hidden") &&
                !permissionsMenu.contains(event.target)
            ) {
                permissionsMenu.classList.add("hidden");
                permissionsButton.setAttribute("aria-expanded", "false");
            }
        });

        permissionItems.forEach(item => {
            item.addEventListener("click", () => {
                const mode = item.getAttribute("data-permission");

                if (!mode || mode === currentPermissionMode) {
                    return;
                }

                currentPermissionMode = mode;
                syncPermissionMenu();
                vscode.postMessage({
                    type: "setPermissionMode",
                    mode
                });
            });
        });

        sandboxToggle.addEventListener("change", () => {
            sandboxEnabled = sandboxToggle.checked;
            vscode.postMessage({
                type: "setSandbox",
                enabled: sandboxEnabled
            });
        });

        permissionsLearnMore.addEventListener("click", () => {
            permissionsMenu.classList.add("hidden");
            permissionsButton.setAttribute("aria-expanded", "false");
            vscode.postMessage({
                type: "openPermissionsSettings"
            });
        });

        // =========================================
        // SCROLL FOLLOWING (PRD 3.5)
        // =========================================
        //
        // Auto-scroll only while the user is at the bottom of the
        // message list; scrolling upward detaches and re-attaches
        // automatically when they return.

        let followOutput = true;

        function autoScroll(force) {
            if (force || followOutput) {
                messages.scrollTop = messages.scrollHeight;
            }
        }

        messages.addEventListener("scroll", () => {
            const distance = messages.scrollHeight - messages.scrollTop - messages.clientHeight;

            followOutput = distance < 48;
        });

        // =========================================
        // STREAMING RENDER THROTTLING (PRD 3.5)
        // =========================================
        //
        // Each stream chunk marks the view dirty; the full Markdown
        // re-render happens at most once per animation frame to keep
        // long responses responsive.

        let streamRenderQueued = false;

        /*
         * A single assistant turn is rendered as ordered parts inside
         * .message-body: markdown text segments and inline tool entries.
         * Text is streamed into the current text part; after a tool entry
         * the next streamed chunk opens a new text part below it, so the
         * turn reads as commentary -> tool -> continuation -> answer.
         */
        function clearAssistantWaiting(element) {
            if (!element) {
                return;
            }
            element.querySelectorAll(".assistant-waiting").forEach(node => node.remove());
        }

        function showAssistantWaiting(element) {
            if (!element) {
                return;
            }
            const body = messageBody(element);
            if (!body || body.querySelector(".assistant-waiting")) {
                return;
            }
            const waiting = document.createElement("div");
            waiting.className = "assistant-waiting";
            const spinner = document.createElement("span");
            spinner.className = "assistant-waiting-spinner";
            waiting.appendChild(spinner);
            const label = document.createElement("span");
            label.textContent = "Thinking…";
            waiting.appendChild(label);
            body.appendChild(waiting);
        }

        function messageElementForId(messageId) {
            if (!messageId) {
                return null;
            }
            const nodes = messages.querySelectorAll(".message.assistant");
            for (let index = 0; index < nodes.length; index += 1) {
                if (nodes[index].dataset.messageId === messageId) {
                    return nodes[index];
                }
            }
            return null;
        }

        function resetActiveStreamParts() {
            streamingTextPart = null;
            streamingAssistantContent = "";
            inlineToolEntries = new Map();
            streamRenderQueued = false;
        }

        function ensureAssistantTurn(message) {
            const scopeId =
                message && typeof message.messageId === "string"
                    ? message.messageId
                    : "";
            if (
                streamingAssistantElement &&
                streamingAssistantElement.isConnected
            ) {
                const currentId =
                    streamingAssistantElement.dataset.messageId || "";
                if (scopeId && currentId && scopeId !== currentId) {
                    return null;
                }
                return streamingAssistantElement;
            }

            const messageId = scopeId || randomUUID();
            const existing = messageElementForId(messageId);
            if (existing) {
                streamingAssistantElement = existing;
                activeAssistantMessageId = messageId;
                activeTurnId =
                    existing.dataset.turnId ||
                    (message && message.turnId) ||
                    randomUUID();
                resetActiveStreamParts();
                return existing;
            }

            streamingAssistantElement = addMessage("assistant", "", {
                silent: true,
                messageId,
                turnId:
                    (message && message.turnId) ||
                    activeTurnId ||
                    randomUUID(),
                timestamp:
                    (message && message.timestamp) || Date.now()
            });
            streamingAssistantElement.classList.add("streaming");
            activeAssistantMessageId = messageId;
            activeTurnId =
                streamingAssistantElement.dataset.turnId || randomUUID();
            resetActiveStreamParts();
            showAssistantWaiting(streamingAssistantElement);
            return streamingAssistantElement;
        }

        function startStreamingTextPart() {
            if (!streamingAssistantElement) {
                return null;
            }
            if (
                streamingTextPart &&
                streamingTextPart.element &&
                streamingTextPart.element.isConnected
            ) {
                return streamingTextPart;
            }
            const body = messageBody(streamingAssistantElement);
            if (!body) {
                return null;
            }
            const element = document.createElement("div");
            element.className = "assistant-text";
            body.appendChild(element);
            streamingTextPart = {
                type: "text",
                content: "",
                element
            };
            return streamingTextPart;
        }

        function renderStreamingTextPart(part) {
            if (!part || !part.element || !part.element.isConnected) {
                return;
            }
            part.element.hidden = !part.content;
            appendAssistantContent(part.element, part.content);
        }

        function flushStreamingTextPart() {
            if (streamingTextPart) {
                renderStreamingTextPart(streamingTextPart);
            }
            autoScroll();
        }

        function appendStreamChunk(chunk) {
            if (!streamingAssistantElement || !chunk) {
                return;
            }
            const part = startStreamingTextPart();
            if (!part) {
                return;
            }
            part.content += chunk;
            streamingAssistantContent += chunk;
            scheduleStreamRender();
        }

        function resetActiveStreamText() {
            if (streamingTextPart && streamingTextPart.element) {
                streamingTextPart.content = "";
                streamingTextPart.element.hidden = true;
                streamingTextPart.element.innerHTML = "";
            } else if (streamingAssistantElement) {
                const body = messageBody(streamingAssistantElement);
                const textParts = body
                    ? body.querySelectorAll(".assistant-text")
                    : [];
                const last = textParts.length
                    ? textParts[textParts.length - 1]
                    : null;
                if (last) {
                    last.hidden = true;
                    last.innerHTML = "";
                }
            }
            streamingAssistantContent = "";
            streamRenderQueued = false;
        }

        function scheduleStreamRender() {
            if (streamRenderQueued || !streamingAssistantElement) {
                return;
            }

            streamRenderQueued = true;

            requestAnimationFrame(() => {
                streamRenderQueued = false;

                if (!streamingAssistantElement) {
                    return;
                }

                renderStreamingTextPart(streamingTextPart);
                autoScroll();
            });
        }

        function inlineToolEventStatus(event) {
            const type = String(event.type || "");
            const status = String(event.status || "");
            if (
                status === "cancelled" ||
                status === "canceled" ||
                status === "paused"
            ) {
                return "stopped";
            }
            if (
                status === "failed" ||
                type === "command_failed" ||
                type === "tool_call_failed"
            ) {
                return "failed";
            }
            if (
                type === "command_completed" ||
                type === "file_read_completed" ||
                type === "search_completed" ||
                type === "file_modified" ||
                type === "tool_call_completed" ||
                status === "completed"
            ) {
                return "completed";
            }
            return "running";
        }

        function isInlineToolEvent(event) {
            if (!event || typeof event.type !== "string") {
                return false;
            }
            return (
                event.type === "tool_call_started" ||
                event.type === "tool_call_progress" ||
                event.type === "tool_call_completed" ||
                event.type === "tool_call_failed" ||
                event.type === "file_read_started" ||
                event.type === "file_read_completed" ||
                event.type === "file_modified" ||
                event.type === "search_started" ||
                event.type === "search_completed" ||
                event.type === "command_started" ||
                event.type === "command_output" ||
                event.type === "command_completed" ||
                event.type === "command_failed"
            );
        }

        function inlineToolStatusText(status) {
            if (status === "completed") {
                return "Done";
            }
            if (status === "failed") {
                return "Failed";
            }
            if (status === "stopped") {
                return "Stopped";
            }
            return "Running";
        }

        function inlineToolIconText(status) {
            if (status === "completed") {
                return "✓";
            }
            if (status === "failed") {
                return "✕";
            }
            if (status === "stopped") {
                return "■";
            }
            return "";
        }

        function renderInlineToolRecord(record) {
            if (!record || !record.element) {
                return;
            }
            const status = record.status || "running";
            record.element.dataset.status = status;
            record.labelEl.textContent = record.label || "Working";
            record.statusEl.textContent = inlineToolStatusText(status);
            record.iconEl.textContent = inlineToolIconText(status);
            record.element.classList.toggle("has-detail", Boolean(record.detail));
            record.bodyEl.textContent = record.detail || "";
            record.bodyEl.hidden = !record.detail;
        }

        function handleInlineToolEvent(event, scopeMessage) {
            if (!isInlineToolEvent(event)) {
                if (
                    event &&
                    event.type === "agent_reasoning_status" &&
                    typeof event.description === "string" &&
                    event.description
                ) {
                    setStatus(event.description);
                }
                return;
            }

            const element = ensureAssistantTurn(scopeMessage || {});
            if (!element) {
                return;
            }
            clearAssistantWaiting(element);
            removeThinkingIndicator();

            // Preserve the text written so far and close the text part
            // before appending the tool entry below it.
            flushStreamingTextPart();
            streamingTextPart = null;

            const operationId =
                (typeof event.operationId === "string" && event.operationId) ||
                (typeof event.toolName === "string" && event.toolName) ||
                "activity-" + (event.eventId || randomUUID());

            let record = inlineToolEntries.get(operationId);
            if (!record) {
                const details = document.createElement("details");
                details.className = "inline-tool";
                details.dataset.operationId = operationId;
                details.dataset.status = "running";

                const summary = document.createElement("summary");
                summary.className = "inline-tool-summary";

                const iconEl = document.createElement("span");
                iconEl.className = "inline-tool-icon";
                iconEl.setAttribute("aria-hidden", "true");

                const labelEl = document.createElement("span");
                labelEl.className = "inline-tool-label";

                const statusEl = document.createElement("span");
                statusEl.className = "inline-tool-status";

                summary.appendChild(iconEl);
                summary.appendChild(labelEl);
                summary.appendChild(statusEl);

                const bodyEl = document.createElement("div");
                bodyEl.className = "inline-tool-body";

                details.appendChild(summary);
                details.appendChild(bodyEl);

                const body = messageBody(element);
                if (!body) {
                    return;
                }
                body.appendChild(details);

                record = {
                    element: details,
                    iconEl,
                    labelEl,
                    statusEl,
                    bodyEl,
                    label: "",
                    status: "running",
                    detail: "",
                    output: ""
                };
                inlineToolEntries.set(operationId, record);
            }

            const status = inlineToolEventStatus(event);
            record.status = status;

            if (
                event.type !== "command_output" &&
                event.type !== "tool_call_progress"
            ) {
                if (
                    typeof event.description === "string" &&
                    event.description.trim()
                ) {
                    record.label = event.description.trim();
                }
            }
            if (!record.label) {
                record.label =
                    (typeof event.description === "string" &&
                        event.description.trim()) ||
                    (typeof event.toolName === "string" &&
                        event.toolName) ||
                    "Working";
            }

            const metadata =
                event.metadata && typeof event.metadata === "object"
                    ? event.metadata
                    : {};
            if (
                typeof metadata.chunk === "string" &&
                metadata.chunk
            ) {
                record.output = (record.output + metadata.chunk).slice(-12000);
            }
            if (
                typeof metadata.outputPreview === "string" &&
                metadata.outputPreview
            ) {
                record.output = metadata.outputPreview;
            }

            const detailLines = [];
            if (typeof event.file === "string" && event.file) {
                detailLines.push("File: " + event.file);
            }
            if (typeof event.command === "string" && event.command) {
                detailLines.push("Command: " + event.command);
            }
            if (typeof event.error === "string" && event.error) {
                detailLines.push("Error: " + event.error);
            }
            if (record.output) {
                detailLines.push(record.output.trim());
            }
            record.detail = detailLines.join("\\n");

            renderInlineToolRecord(record);

            if (status === "failed") {
                record.element.open = true;
            }
            if (
                typeof event.description === "string" &&
                event.description.trim()
            ) {
                setStatus(event.description.trim());
            }
            autoScroll();
        }

        // =========================================
        // MESSAGES (PRD 7.3, FR-008)
        // =========================================

        function messageBody(element) {
            return element.querySelector(".message-body");
        }

        function appendAssistantContentFallback(element, content) {
            const fenceMarker = String.fromCharCode(96).repeat(3);
            const fence = new RegExp(
                fenceMarker + "([a-zA-Z0-9_+-]*)?\\n?([\\s\\S]*?)" + fenceMarker,
                "g"
            );
            let cursor = 0;
            let match;

            while ((match = fence.exec(content)) !== null) {
                if (match.index > cursor) {
                    const text = document.createElement("div");
                    text.textContent = content.slice(cursor, match.index);
                    element.appendChild(text);
                }

                const block = document.createElement("div");
                block.className = "code-block";
                const language = match[1] || "code";

                const head = document.createElement("div");
                head.className = "code-head";

                const label = document.createElement("span");
                label.className = "code-lang";
                label.textContent = language;
                head.appendChild(label);

                const copy = document.createElement("button");
                copy.type = "button";
                copy.className = "copy-code";
                copy.textContent = "Copy";
                head.appendChild(copy);

                const pre = document.createElement("pre");
                const code = document.createElement("code");
                code.textContent = match[2];
                pre.appendChild(code);

                block.setAttribute("data-language", language);
                block.appendChild(head);
                block.appendChild(pre);
                element.appendChild(block);
                cursor = fence.lastIndex;
            }

            if (cursor < content.length || cursor === 0) {
                const text = document.createElement("div");
                text.textContent = content.slice(cursor);
                element.appendChild(text);
            }
        }

        function appendAssistantContent(element, content) {
            const renderer = window.localsaturMarkdown;

            if (renderer && typeof renderer.renderMarkdown === "function") {
                // The renderer escapes all input before emitting markup.
                element.innerHTML = renderer.renderMarkdown(content);
                return;
            }

            appendAssistantContentFallback(element, content);
        }

        // Delegated handlers keep working across streaming re-renders
        // (PRD 3.2: copy-to-clipboard per code block).

        messages.addEventListener("click", async event => {
            const target = event.target instanceof Element ? event.target : null;

            if (!target) {
                return;
            }

            const copyButton = target.closest(".copy-code");

            if (!copyButton) {
                return;
            }

            const block = copyButton.closest(".code-block");
            const code = block ? block.querySelector("code") : null;
            const original = copyButton.textContent;

            try {
                await navigator.clipboard.writeText(code ? code.textContent : "");
                copyButton.textContent = "Copied";
                setStatus("Code copied");
            } catch {
                copyButton.textContent = "Copy unavailable";
            }

            window.setTimeout(() => {
                copyButton.textContent = original || "Copy";
            }, 1600);
        });

        // =========================================
        // MESSAGE ACTIONS (PRD 3.4)
        // =========================================

        let lastUserPrompt = null;

        function actionButton(label, title, onClick) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = label;
            button.title = title;
            button.setAttribute("aria-label", title);
            button.addEventListener("click", onClick);

            return button;
        }

        function addMessageActions(messageElement, content) {
            if (
                !messageElement ||
                !messageElement.classList.contains("assistant") ||
                messageElement.classList.contains("welcome") ||
                !content ||
                messageElement.querySelector(".message-actions")
            ) {
                return;
            }

            const actions = document.createElement("div");
            actions.className = "message-actions";

            const copy = actionButton("Copy", "Copy response", async () => {
                try {
                    await navigator.clipboard.writeText(content);
                    copy.textContent = "Copied";
                    setStatus("Response copied");
                } catch {
                    copy.textContent = "Copy unavailable";
                }

                window.setTimeout(() => {
                    copy.textContent = "Copy";
                }, 1600);
            });

            actions.appendChild(copy);

            const regenerate = actionButton(
                "Regenerate",
                "Regenerate response",
                () => {
                    if (!lastUserPrompt || chatRunning) {
                        return;
                    }

                    setStatus("Regenerating...");
                    submitChat(
                        lastUserPrompt.raw,
                        lastUserPrompt.mode,
                        lastUserPrompt.attachments,
                        lastUserPrompt.display,
                        { skipUserBubble: true }
                    );
                }
            );

            regenerate.disabled = !lastUserPrompt;
            actions.appendChild(regenerate);

            const up = actionButton("\uD83D\uDC4D", "Good response", () => {
                const selected = up.classList.contains("selected");

                up.classList.remove("selected");
                down.classList.remove("selected");

                if (!selected) {
                    up.classList.add("selected");
                    setStatus("Thanks for your feedback");
                }
            });

            const down = actionButton("\uD83D\uDC4E", "Bad response", () => {
                const selected = down.classList.contains("selected");

                up.classList.remove("selected");
                down.classList.remove("selected");

                if (!selected) {
                    down.classList.add("selected");
                    setStatus("Thanks for your feedback");
                }
            });

            actions.appendChild(up);
            actions.appendChild(down);

            messageElement.appendChild(actions);
        }

        function addMessage(role, content, options) {
            const silent = Boolean(options && options.silent);
            const messageId = options && options.messageId ? options.messageId : randomUUID();
            const turnId = options && options.turnId ? options.turnId : randomUUID();
            const timestamp = options && options.timestamp ? options.timestamp : Date.now();

            const element = document.createElement("div");
            element.className = "message " + role;
            element.dataset.messageId = messageId;
            element.dataset.turnId = turnId;
            element.dataset.timestamp = timestamp;

            const head = document.createElement("div");
            head.className = "message-head";

            const roleLabel = document.createElement("span");
            roleLabel.className = "message-role";
            roleLabel.textContent =
                role === "user"
                    ? "You"
                    : role === "error"
                        ? "Attention"
                        : "LocalSatur AI";

            const time = document.createElement("span");
            time.className = "message-time";
            time.textContent = new Date(timestamp).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit"
            });

            head.appendChild(roleLabel);
            head.appendChild(time);

            const body = document.createElement("div");
            body.className = "message-body";

            if (role === "assistant") {
                appendAssistantContent(body, content);
            } else {
                body.textContent = content;
            }

            element.appendChild(head);
            element.appendChild(body);

            if (role === "assistant" && !silent) {
                addMessageActions(element, content);
            }

            messages.appendChild(element);
            autoScroll(silent ? false : true);

            return element;
        }

        // =========================================
        // ACTIVITY TIMELINE (PRD 7.5, FR-013)
        // =========================================

        /*
         * "Thinking" is a transient indicator shown while the model
         * executes. As soon as the first real activity arrives it is
         * replaced by concrete activity timeline entries (tool calls,
         * file operations, warnings) emitted by the engine.
         */
        let thinkingElement = null;

        function showThinkingIndicator(labelText) {
            if (thinkingElement) {
                thinkingElement.remove();
            }

            thinkingElement = document.createElement("div");
            thinkingElement.className = "activity activity-iteration activity-thinking";

            const label = document.createElement("div");
            label.className = "activity-label";
            label.textContent = labelText || "Preparing request";
            thinkingElement.appendChild(label);

            messages.appendChild(thinkingElement);
            autoScroll();
        }

        // =========================================
        // COPILOT-STYLE LIVE ACTIVITY PANEL
        // =========================================

        let activeActivityPanel = null;
        let latestLiveSnapshot = null;
        let livePanelExpanded = true;
        let livePanelActiveTab = "history"; // "history" | "commands" | "files"
        let liveClockTimer = null;

        function startLiveClock() {
            if (liveClockTimer) {
                return;
            }
            liveClockTimer = setInterval(() => {
                if (latestLiveSnapshot) {
                    renderLiveActivityPanel(latestLiveSnapshot);
                    renderBackgroundOpsBar(latestLiveSnapshot);
                }
            }, 1000);
        }

        function stopLiveClock() {
            if (liveClockTimer) {
                clearInterval(liveClockTimer);
                liveClockTimer = null;
            }
        }

        function isActivePhase(phase) {
            return (
                phase !== "completed" &&
                phase !== "failed" &&
                phase !== "cancelled" &&
                phase !== "paused"
            );
        }

        function formatCompletedSummary(metrics) {
            if (!metrics) {
                return "";
            }
            const parts = [
                "Read " + (metrics.filesInspected || 0) + " file(s)",
                "searched " + (metrics.searches || 0) + " query(s)",
                "executed " + (metrics.commandsExecuted || 0) + " command(s)",
                "modified " + (metrics.filesModified || 0) + " file(s)"
            ];
            if ((metrics.retries || 0) > 0) {
                parts.push(metrics.retries + " retry(s)");
            }
            return parts.join(", ") + ".";
        }

        function renderBackgroundOpsBar(snapshot) {
            const cmds = Array.isArray(snapshot && snapshot.backgroundCommands)
                ? snapshot.backgroundCommands
                : [];
            if (cmds.length === 0) {
                backgroundOpsBar.classList.add("hidden");
                return;
            }

            const running = cmds.filter(c => c.status === "running");
            const activeCmd = running[0] || cmds[cmds.length - 1];
            const elapsedMs = activeCmd.status === "running"
                ? Math.max(0, Date.now() - activeCmd.startedAt)
                : activeCmd.durationMs || 0;

            backgroundOpsBar.classList.remove("hidden");
            backgroundOpsSummary.textContent =
                (running.length > 0
                    ? "Background (" + running.length + ") · "
                    : "Commands (" + cmds.length + ") · ") +
                activeCmd.command +
                " · " +
                formatElapsed(elapsedMs) +
                (activeCmd.status !== "running"
                    ? " (" + activeCmd.status + (typeof activeCmd.exitCode === "number" ? ", exit " + activeCmd.exitCode : "") + ")"
                    : "");

            backgroundOpsActions.innerHTML = "";

            const viewBtn = document.createElement("button");
            viewBtn.type = "button";
            viewBtn.className = "lap-btn";
            viewBtn.textContent = "Output";
            viewBtn.addEventListener("click", () => {
                vscode.postMessage({
                    type: "getBackgroundCommandOutput",
                    operationId: activeCmd.operationId
                });
            });
            backgroundOpsActions.appendChild(viewBtn);

            if (activeCmd.canCancel) {
                const cancelBtn = document.createElement("button");
                cancelBtn.type = "button";
                cancelBtn.className = "lap-btn danger";
                cancelBtn.textContent = "Cancel";
                cancelBtn.addEventListener("click", () => {
                    vscode.postMessage({
                        type: "cancelBackgroundCommand",
                        operationId: activeCmd.operationId
                    });
                });
                backgroundOpsActions.appendChild(cancelBtn);
            }
        }

        function ensureLiveActivityPanel() {
            if (activeActivityPanel && activeActivityPanel.isConnected) {
                return activeActivityPanel;
            }
            const panelEl = document.createElement("section");
            panelEl.className = "live-activity-panel";
            panelEl.setAttribute("aria-label", "Live agent execution activity");
            if (streamingAssistantElement && streamingAssistantElement.parentNode === messages) {
                messages.insertBefore(panelEl, streamingAssistantElement);
            } else {
                messages.appendChild(panelEl);
            }
            activeActivityPanel = panelEl;
            return panelEl;
        }

        function renderLiveActivityPanel(snapshot) {
            if (!snapshot) {
                return;
            }
            latestLiveSnapshot = snapshot;
            removeThinkingIndicator();

            const running = isActivePhase(snapshot.phase);
            if (running) {
                startLiveClock();
            } else {
                stopLiveClock();
            }

            const panelEl = ensureLiveActivityPanel();
            const hasErrors = Array.isArray(snapshot.errors) && snapshot.errors.some(e => e.recoveryState !== "resolved");
            panelEl.className =
                "live-activity-panel" +
                (hasErrors || snapshot.phase === "failed" ? " has-error" : "") +
                (snapshot.phase === "paused" || snapshot.phase === "waiting_for_user_input" ? " is-paused" : "") +
                (snapshot.phase === "completed" ? " is-completed" : "");

            const totalElapsedMs = running && snapshot.taskStartedAt
                ? Math.max(snapshot.metrics?.totalDurationMs || 0, Date.now() - snapshot.taskStartedAt)
                : snapshot.metrics?.totalDurationMs || 0;

            panelEl.innerHTML = "";

            // Header
            const header = document.createElement("div");
            header.className = "lap-header";

            const phaseGroup = document.createElement("div");
            phaseGroup.className = "lap-phase-group";

            const dot = document.createElement("span");
            dot.className =
                "lap-dot " +
                (snapshot.phase === "completed"
                    ? "ok"
                    : snapshot.phase === "failed" || hasErrors
                        ? "error"
                        : snapshot.phase === "paused" || snapshot.phase === "waiting_for_user_input" || snapshot.phase === "recovering_from_error"
                            ? "warn"
                            : running
                                ? "active"
                                : "");
            phaseGroup.appendChild(dot);

            const phaseLabel = document.createElement("span");
            phaseLabel.className = "lap-phase-label";
            phaseLabel.textContent = snapshot.phaseLabel || "Working";
            phaseGroup.appendChild(phaseLabel);

            const elapsedEl = document.createElement("span");
            elapsedEl.className = "lap-elapsed";
            elapsedEl.textContent = formatElapsed(totalElapsedMs);
            phaseGroup.appendChild(elapsedEl);

            const indicators = document.createElement("div");
            indicators.className = "lap-indicators";

            if (snapshot.modelStreaming) {
                const b = document.createElement("span");
                b.className = "lap-badge active";
                b.textContent = "Streaming";
                indicators.appendChild(b);
            } else if (snapshot.modelResponding) {
                const b = document.createElement("span");
                b.className = "lap-badge active";
                b.textContent = "Model busy";
                indicators.appendChild(b);
            }

            if ((snapshot.toolsExecutingCount || 0) > 0) {
                const b = document.createElement("span");
                b.className = "lap-badge active";
                b.textContent = snapshot.toolsExecutingCount + " tool(s) running";
                indicators.appendChild(b);
            }

            if (snapshot.providerState && snapshot.providerState.attempt > 1) {
                const b = document.createElement("span");
                b.className = "lap-badge warn";
                b.textContent = "Attempt " + snapshot.providerState.attempt + "/" + snapshot.providerState.maxAttempts;
                indicators.appendChild(b);
            }

            phaseGroup.appendChild(indicators);
            header.appendChild(phaseGroup);

            // User controls (Pause / Resume / Cancel / Retry / Expand-Collapse)
            const controls = document.createElement("div");
            controls.className = "lap-controls";

            if (running) {
                const pBtn = document.createElement("button");
                pBtn.type = "button";
                pBtn.className = "lap-btn";
                pBtn.textContent = "Pause";
                pBtn.addEventListener("click", () => {
                    vscode.postMessage({ type: "pauseChat" });
                });
                controls.appendChild(pBtn);

                const cBtn = document.createElement("button");
                cBtn.type = "button";
                cBtn.className = "lap-btn danger";
                cBtn.textContent = "Cancel";
                cBtn.addEventListener("click", () => {
                    vscode.postMessage({ type: "cancelChat" });
                });
                controls.appendChild(cBtn);
            } else if (snapshot.phase === "paused" || snapshot.phase === "waiting_for_user_input") {
                const rBtn = document.createElement("button");
                rBtn.type = "button";
                rBtn.className = "lap-btn";
                rBtn.textContent = "Resume";
                rBtn.addEventListener("click", () => {
                    setRunning(true);
                    vscode.postMessage({ type: "resumeCheckpoint" });
                });
                controls.appendChild(rBtn);
            } else if (snapshot.phase === "failed" || hasErrors) {
                const retryBtn = document.createElement("button");
                retryBtn.type = "button";
                retryBtn.className = "lap-btn";
                retryBtn.textContent = "Retry";
                retryBtn.addEventListener("click", () => {
                    setRunning(true);
                    vscode.postMessage({ type: "retryFailedOperation" });
                });
                controls.appendChild(retryBtn);
            }

            const toggleBtn = document.createElement("button");
            toggleBtn.type = "button";
            toggleBtn.className = "lap-btn";
            toggleBtn.textContent = livePanelExpanded ? "Collapse" : "Expand";
            toggleBtn.addEventListener("click", () => {
                livePanelExpanded = !livePanelExpanded;
                renderLiveActivityPanel(latestLiveSnapshot);
            });
            controls.appendChild(toggleBtn);

            header.appendChild(controls);
            panelEl.appendChild(header);

            const body = document.createElement("div");
            body.className = "lap-body";

            // A. Current task
            if (snapshot.currentTask) {
                const taskTitle = document.createElement("div");
                taskTitle.className = "lap-task-title";
                taskTitle.textContent = snapshot.currentTask;
                body.appendChild(taskTitle);
            }

            // B. Current operation & last success
            if (snapshot.currentOperation) {
                const opEl = document.createElement("div");
                opEl.className = "lap-current-op";
                opEl.textContent = (running ? "› " : "") + snapshot.currentOperation;
                body.appendChild(opEl);
            }

            if (snapshot.lastSuccessfulOperation) {
                const lastEl = document.createElement("div");
                lastEl.className = "lap-last-success";
                lastEl.textContent = "Last completed: " + snapshot.lastSuccessfulOperation;
                body.appendChild(lastEl);
            }

            // Stall banner (only when stalled)
            if (snapshot.stalledOperation && running) {
                const stallEl = document.createElement("div");
                stallEl.className = "lap-stall-banner";
                stallEl.textContent =
                    "Long-running operation (" +
                    formatElapsed(snapshot.stalledOperation.idleMs) +
                    " without new output): " +
                    snapshot.stalledOperation.operation +
                    " [" +
                    snapshot.stalledOperation.state +
                    "]";
                body.appendChild(stallEl);
            }

            // C. Completed activity summary
            const summaryEl = document.createElement("div");
            summaryEl.className = "lap-summary";
            summaryEl.textContent = formatCompletedSummary(snapshot.metrics);
            body.appendChild(summaryEl);

            // E. Immediate Errors & Recovery
            if (Array.isArray(snapshot.errors) && snapshot.errors.length > 0) {
                const errWrap = document.createElement("div");
                errWrap.className = "lap-errors";
                snapshot.errors.slice(-4).forEach(err => {
                    const row = document.createElement("div");
                    row.className =
                        "lap-error-item" +
                        (err.recoveryState === "resolved" ? " resolved" : "");

                    const txt = document.createElement("div");
                    txt.textContent = "[" + err.source + "] " + err.message;
                    row.appendChild(txt);

                    const stateBadge = document.createElement("span");
                    stateBadge.className =
                        "lap-badge " +
                        (err.recoveryState === "resolved"
                            ? "ok"
                            : err.recoveryState === "retrying" || err.recoveryState === "recovering"
                                ? "warn"
                                : "error");
                    stateBadge.textContent = err.recoveryState.replace(/_/g, " ");
                    row.appendChild(stateBadge);

                    errWrap.appendChild(row);
                });
                body.appendChild(errWrap);
            }

            // Expanded Details (Task History, Background Commands, Files)
            if (livePanelExpanded) {
                const details = document.createElement("div");
                details.className = "lap-details";

                const tabs = document.createElement("div");
                tabs.className = "lap-tabs";

                const bgCount = (snapshot.backgroundCommands || []).length;
                const fileCount = (snapshot.modifiedFiles || []).length + (snapshot.inspectedFiles || []).length;
                const evtCount = (snapshot.events || []).length;

                [
                    { id: "history", label: "Activity (" + evtCount + ")" },
                    { id: "commands", label: "Commands (" + bgCount + ")" },
                    { id: "files", label: "Files (" + fileCount + ")" }
                ].forEach(t => {
                    const btn = document.createElement("button");
                    btn.type = "button";
                    btn.className = "lap-tab" + (livePanelActiveTab === t.id ? " active" : "");
                    btn.textContent = t.label;
                    btn.addEventListener("click", () => {
                        livePanelActiveTab = t.id;
                        renderLiveActivityPanel(latestLiveSnapshot);
                    });
                    tabs.appendChild(btn);
                });

                details.appendChild(tabs);

                if (livePanelActiveTab === "history") {
                    const list = document.createElement("div");
                    list.className = "lap-events-list";
                    const events = (snapshot.events || []).slice(-30).reverse();
                    if (events.length === 0) {
                        const empty = document.createElement("div");
                        empty.className = "lap-last-success";
                        empty.textContent = "Waiting for execution events...";
                        list.appendChild(empty);
                    } else {
                        events.forEach(evt => {
                            const row = document.createElement("div");
                            row.className = "lap-event-row";

                            const time = document.createElement("span");
                            time.className = "lap-event-time";
                            time.textContent = new Date(evt.timestamp).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                                second: "2-digit"
                            });
                            row.appendChild(time);

                            const desc = document.createElement("span");
                            desc.className = "lap-event-desc";
                            desc.textContent = evt.description;
                            row.appendChild(desc);

                            if (typeof evt.durationMs === "number") {
                                const dur = document.createElement("span");
                                dur.className = "lap-event-dur";
                                dur.textContent = evt.durationMs + "ms";
                                row.appendChild(dur);
                            }

                            list.appendChild(row);
                        });
                    }
                    details.appendChild(list);
                } else if (livePanelActiveTab === "commands") {
                    const cmds = snapshot.backgroundCommands || [];
                    if (cmds.length === 0) {
                        const empty = document.createElement("div");
                        empty.className = "lap-last-success";
                        empty.textContent = "No commands executed in this task.";
                        details.appendChild(empty);
                    } else {
                        cmds.slice().reverse().forEach(cmd => {
                            const card = document.createElement("div");
                            card.className = "lap-cmd-card";

                            const head = document.createElement("div");
                            head.className = "lap-cmd-head";

                            const title = document.createElement("span");
                            title.className = "lap-cmd-title";
                            const dur = cmd.status === "running"
                                ? formatElapsed(Math.max(0, Date.now() - cmd.startedAt))
                                : formatElapsed(cmd.durationMs || 0);
                            title.textContent =
                                cmd.command +
                                " · " +
                                cmd.status +
                                (typeof cmd.exitCode === "number" ? " (exit " + cmd.exitCode + ")" : "") +
                                " · " +
                                dur;
                            head.appendChild(title);

                            const btns = document.createElement("div");
                            btns.className = "lap-controls";
                            const outBtn = document.createElement("button");
                            outBtn.type = "button";
                            outBtn.className = "lap-btn";
                            outBtn.textContent = "View output";
                            outBtn.addEventListener("click", () => {
                                vscode.postMessage({
                                    type: "getBackgroundCommandOutput",
                                    operationId: cmd.operationId
                                });
                            });
                            btns.appendChild(outBtn);

                            if (cmd.canCancel) {
                                const killBtn = document.createElement("button");
                                killBtn.type = "button";
                                killBtn.className = "lap-btn danger";
                                killBtn.textContent = "Cancel";
                                killBtn.addEventListener("click", () => {
                                    vscode.postMessage({
                                        type: "cancelBackgroundCommand",
                                        operationId: cmd.operationId
                                    });
                                });
                                btns.appendChild(killBtn);
                            }

                            head.appendChild(btns);
                            card.appendChild(head);

                            if (cmd.cwd) {
                                const cwdEl = document.createElement("div");
                                cwdEl.className = "lap-last-success";
                                cwdEl.textContent = "cwd: " + cmd.cwd;
                                card.appendChild(cwdEl);
                            }

                            if (cmd.outputPreview) {
                                const pre = document.createElement("pre");
                                pre.className = "lap-cmd-preview";
                                pre.textContent = cmd.outputPreview;
                                card.appendChild(pre);
                            }

                            if (cmd.error) {
                                const errEl = document.createElement("div");
                                errEl.className = "lap-error-item";
                                errEl.textContent = cmd.error;
                                card.appendChild(errEl);
                            }

                            details.appendChild(card);
                        });
                    }
                } else if (livePanelActiveTab === "files") {
                    const mod = snapshot.modifiedFiles || [];
                    const insp = snapshot.inspectedFiles || [];

                    if (mod.length > 0) {
                        const lbl = document.createElement("div");
                        lbl.className = "lap-section-label";
                        lbl.textContent = "Modified Files (" + mod.length + ")";
                        details.appendChild(lbl);

                        const list = document.createElement("div");
                        list.className = "lap-files-list";
                        mod.forEach(filePath => {
                            const chip = document.createElement("button");
                            chip.type = "button";
                            chip.className = "lap-file-chip";
                            chip.textContent = filePath;
                            chip.addEventListener("click", () => {
                                vscode.postMessage({ type: "openModifiedFile", path: filePath });
                            });
                            list.appendChild(chip);
                        });
                        details.appendChild(list);
                    }

                    if (insp.length > 0) {
                        const lbl = document.createElement("div");
                        lbl.className = "lap-section-label";
                        lbl.textContent = "Inspected Files (" + insp.length + ")";
                        details.appendChild(lbl);

                        const list = document.createElement("div");
                        list.className = "lap-files-list";
                        insp.forEach(filePath => {
                            const chip = document.createElement("button");
                            chip.type = "button";
                            chip.className = "lap-file-chip";
                            chip.textContent = filePath;
                            chip.addEventListener("click", () => {
                                vscode.postMessage({ type: "openModifiedFile", path: filePath });
                            });
                            list.appendChild(chip);
                        });
                        details.appendChild(list);
                    }

                    if (mod.length === 0 && insp.length === 0) {
                        const empty = document.createElement("div");
                        empty.className = "lap-last-success";
                        empty.textContent = "No files inspected or modified yet.";
                        details.appendChild(empty);
                    }
                }

                body.appendChild(details);
            }

            panelEl.appendChild(body);
            autoScroll();
        }

        commandOutputClose.addEventListener("click", () => {
            commandOutputModal.classList.add("hidden");
        });

        commandOutputModal.addEventListener("click", event => {
            if (event.target === commandOutputModal) {
                commandOutputModal.classList.add("hidden");
            }
        });

        function removeThinkingIndicator() {
            if (thinkingElement) {
                thinkingElement.remove();
                thinkingElement = null;
            }
        }

        /*
         * Live activity timeline (PRD 7.5, FR-013). Each entry shows
         * the plain-language activity, the concrete tool when known,
         * and optional detail. Consecutive identical entries collapse
         * into a single entry with a counter so long runs stay
         * readable instead of flooding the transcript.
         */
        let lastActivityKey = "";

        let lastActivityElement = null;

        function activityKindClass(kind) {
            switch (kind) {
                case "attention":
                    return "activity-attention";
                case "blocked":
                    return "activity-blocked";
                case "failed":
                    return "activity-failed";
                case "completed":
                    return "activity-completed";
                default:
                    return "activity-working";
            }
        }

        function addActivityEntry(update) {
            if (!update || typeof update.label !== "string") {
                return;
            }

            removeThinkingIndicator();

            const label = update.label;
            const toolName =
                typeof update.toolName === "string" &&
                update.toolName
                    ? update.toolName
                    : "";
            const kind = update.kind || "working";
            const key = label + "|" + toolName;

            // Collapse consecutive identical activities into a counter.
            const last = pendingActivities[pendingActivities.length - 1];
            if (last && last.key === key && last.count !== undefined) {
                last.count += 1;
                return;
            }

            pendingActivities.push({
                key,
                label,
                toolName,
                kind,
                detail:
                    typeof update.detail === "string" &&
                    update.detail.trim()
                        ? update.detail.trim()
                        : "",
                count: last && last.key === key ? undefined : 1
            });

            // Render inline into the active streaming assistant turn so
            // tool operations appear as part of the conversation, not as
            // a separate task-card timeline.
            if (streamingAssistantElement) {
                renderPendingActivities(streamingAssistantElement);
            }
        }

        function renderPendingActivities(container) {
            if (!pendingActivities.length) {
                return;
            }

            const section = document.createElement("div");
            section.className = "activity-section";

            const head = document.createElement("div");
            head.className = "activity-section-head";

            const title = document.createElement("div");
            title.className = "activity-section-title";
            title.textContent = "Actions";
            head.appendChild(title);

            const collapse = document.createElement("button");
            collapse.className = "activity-section-toggle";
            collapse.type = "button";
            collapse.textContent = "Collapse";
            collapse.addEventListener("click", () => {
                const hidden = section.classList.toggle("collapsed");
                collapse.textContent = hidden ? "Expand" : "Collapse";
            });
            head.appendChild(collapse);

            section.appendChild(head);

            const list = document.createElement("div");
            list.className = "activity-section-list";

            pendingActivities.forEach(activity => {
                const entry = document.createElement("div");
                entry.className =
                    "activity activity-inline " +
                    activityKindClass(activity.kind);
                entry.setAttribute("data-activity-key", activity.key);

                const headEl = document.createElement("div");
                headEl.className = "activity-head";

                const labelEl = document.createElement("div");
                labelEl.className = "activity-label";
                labelEl.textContent = activity.label;
                headEl.appendChild(labelEl);

                if (activity.toolName) {
                    const tool = document.createElement("span");
                    tool.className = "activity-tool";
                    tool.textContent = activity.toolName;
                    headEl.appendChild(tool);
                }

                if (activity.count > 1) {
                    const count = document.createElement("span");
                    count.className = "activity-count";
                    count.textContent = "x" + activity.count;
                    headEl.appendChild(count);
                }

                entry.appendChild(headEl);

                if (activity.detail) {
                    const detailEl = document.createElement("div");
                    detailEl.className = "activity-detail collapsed";
                    detailEl.textContent = activity.detail;
                    entry.appendChild(detailEl);

                    const toggle = document.createElement("button");
                    toggle.className = "activity-toggle";
                    toggle.type = "button";
                    toggle.textContent = "Expand";
                    toggle.addEventListener("click", () => {
                        const collapsed =
                            detailEl.classList.toggle("collapsed");
                        toggle.textContent = collapsed
                            ? "Expand"
                            : "Collapse";
                    });
                    entry.appendChild(toggle);
                }

                list.appendChild(entry);
            });

            section.appendChild(list);
            container.appendChild(section);
            pendingActivities = [];
        }

        function clearPendingActivities() {
            pendingActivities = [];
        }

        function clearActivityTimeline() {
            lastActivityKey = "";
            lastActivityElement = null;
            if (activeActivityPanel) {
                activeActivityPanel.remove();
            }
            activeActivityPanel = null;
            latestLiveSnapshot = null;
            livePanelExpanded = true;
            pendingActivities = [];
            stopLiveClock();
            backgroundOpsBar.classList.add("hidden");
            messages
                .querySelectorAll(".live-activity-panel")
                .forEach(panelEl => panelEl.remove());
            messages
                .querySelectorAll(".activity[data-activity-key]")
                .forEach(entry => entry.remove());
        }

        /*
         * Reset all per-turn view state when the transcript is replaced
         * wholesale (session switch, new chat, reloaded conversation).
         * Leaving references to detached nodes behind lets the next turn
         * re-create panels/messages or render into elements that are no
         * longer attached to the DOM.
         */
        function resetTurnViewState() {
            streamingAssistantElement = null;
            streamingAssistantContent = "";
            streamingTextPart = null;
            inlineToolEntries = new Map();
            activeAssistantMessageId = null;
            activeTurnId = null;
            streamRenderQueued = false;
            clearActivityTimeline();
            removeThinkingIndicator();
        }

        // =========================================
        // EDIT PROPOSALS (PRD 7.5, FR-015/016)
        // =========================================

        function addProposal(proposal) {
            const wrapper = document.createElement("div");
            wrapper.className = "proposal";
            wrapper.setAttribute(
                "data-proposal-id",
                proposal.id
            );

            const title = document.createElement("div");
            title.className = "proposal-title";
            title.textContent =
                proposal.operation === "delete"
                    ? "Delete Proposal"
                    : proposal.operation === "rename"
                        ? "Rename Proposal"
                        : "Edit Proposal";

            const file = document.createElement("div");
            file.className = "proposal-path";
            file.textContent =
                proposal.operation === "rename"
                    ? proposal.path + " → " + proposal.targetPath
                    : proposal.path;

            const reason = document.createElement("div");
            reason.className = "proposal-reason";
            reason.textContent = proposal.reason;

            const buttons = document.createElement("div");
            buttons.className = "buttons";

            const review = document.createElement("button");
            review.textContent = "Review Diff";
            review.addEventListener("click", () => {
                vscode.postMessage({
                    type: "reviewEdit",
                    proposalId: proposal.id
                });
            });

            const approve = document.createElement("button");
            approve.className = "primary";
            approve.textContent = "Approve";
            approve.addEventListener("click", () => {
                vscode.postMessage({
                    type: "approveEdit",
                    proposalId: proposal.id
                });
            });

            const reject = document.createElement("button");
            reject.className = "danger";
            reject.textContent = "Reject";
            reject.addEventListener("click", () => {
                vscode.postMessage({
                    type: "rejectEdit",
                    proposalId: proposal.id
                });
            });

            buttons.appendChild(review);
            buttons.appendChild(approve);
            buttons.appendChild(reject);

            wrapper.appendChild(title);
            wrapper.appendChild(file);
            wrapper.appendChild(reason);
            wrapper.appendChild(buttons);

            messages.appendChild(wrapper);
            autoScroll();
        }

        function removeProposalCard(proposalId) {
            if (!proposalId) {
                return;
            }

            const card = messages.querySelector(
                '[data-proposal-id="' + proposalId + '"]'
            );

            if (card) {
                card.remove();
            }
        }

        // =========================================
        // APPROVAL CARDS (PRD 5.1)
        // =========================================

        function approvalField(label, value) {
            const field = document.createElement("div");
            field.className = "approval-field";

            const labelElement = document.createElement("span");
            labelElement.className = "label";
            labelElement.textContent = label + ": ";

            const valueElement = document.createElement("code");
            valueElement.textContent = value;

            field.appendChild(labelElement);
            field.appendChild(valueElement);
            return field;
        }

        function addApprovalCard(request) {
            if (!request || !request.id) {
                return;
            }

            // Ignore duplicate cards for the same pending request.
            const selector = '[data-approval-id="' + request.id + '"]';

            if (messages.querySelector(selector)) {
                return;
            }

            const wrapper = document.createElement("div");
            wrapper.className = "approval-card";
            wrapper.setAttribute("data-approval-id", request.id);

            const head = document.createElement("div");
            head.className = "approval-head";

            const risk = document.createElement("span");
            risk.className = "approval-risk " + (request.risk || "medium");
            risk.textContent = (request.risk || "medium") + " risk";

            const title = document.createElement("span");
            title.textContent = "Agent permission request";

            head.appendChild(risk);
            head.appendChild(title);
            wrapper.appendChild(head);

            const body = document.createElement("div");
            body.className = "approval-body";

            body.appendChild(
                approvalField("Operation", request.operation || "")
            );
            body.appendChild(
                approvalField("Tool", request.tool || "")
            );
            body.appendChild(
                approvalField("Resource", request.resource || "")
            );

            if (request.detail) {
                body.appendChild(
                    approvalField("Details", request.detail)
                );
            }

            wrapper.appendChild(body);

            const actions = document.createElement("div");
            actions.className = "approval-actions";

            const respond = (decision, approveForSession) => {
                vscode.postMessage({
                    type: "approvalResponse",
                    id: request.id,
                    decision,
                    approveForSession
                });
                wrapper.remove();
            };

            const approve = document.createElement("button");
            approve.className = "approve";
            approve.type = "button";
            approve.textContent = "Approve";
            approve.addEventListener("click", () =>
                respond("approved", false)
            );

            const approveSession = document.createElement("button");
            approveSession.className = "approve";
            approveSession.type = "button";
            approveSession.textContent = "Approve for session";
            approveSession.addEventListener("click", () =>
                respond("approved", true)
            );

            const reject = document.createElement("button");
            reject.className = "danger";
            reject.type = "button";
            reject.textContent = "Reject";
            reject.addEventListener("click", () =>
                respond("rejected", false)
            );

            actions.appendChild(approve);
            actions.appendChild(approveSession);
            actions.appendChild(reject);

            wrapper.appendChild(actions);
            messages.appendChild(wrapper);
            autoScroll();
        }

        // =========================================
        // PLAN CARDS (PRD FR-010)
        // =========================================

        function addPlanCard(plan, message) {
            if (!plan || !Array.isArray(plan.steps) || plan.steps.length === 0) {
                return;
            }

            const wrapper = document.createElement("div");
            wrapper.className = "plan-card";

            const title = document.createElement("div");
            title.className = "plan-title";
            title.textContent = "Implementation Plan";

            wrapper.appendChild(title);

            if (plan.summary) {
                const summary = document.createElement("div");
                summary.className = "plan-summary";
                summary.textContent = plan.summary;
                wrapper.appendChild(summary);
            }

            const steps = document.createElement("ol");
            steps.className = "plan-steps";

            plan.steps.forEach((step, stepIndex) => {
                const item = document.createElement("li");
                item.className = "plan-step";

                const number = document.createElement("span");
                number.className = "plan-step-number";
                number.textContent = String(stepIndex + 1) + ".";
                item.appendChild(number);

                const content = document.createElement("span");

                const titleSpan = document.createElement("span");
                titleSpan.className = "plan-step-title";
                titleSpan.textContent = step.title;
                content.appendChild(titleSpan);

                const chip = document.createElement("span");
                chip.className = "plan-action-chip action-" + (step.action || "other");
                chip.textContent = step.action || "other";
                content.appendChild(chip);

                if (Array.isArray(step.files) && step.files.length > 0) {
                    const files = document.createElement("div");
                    files.className = "plan-files";

                    step.files.forEach(file => {
                        const fileLabel = document.createElement("span");
                        fileLabel.className = "plan-file";
                        fileLabel.textContent = file;
                        files.appendChild(fileLabel);
                    });

                    content.appendChild(files);
                }

                item.appendChild(content);
                steps.appendChild(item);
            });

            wrapper.appendChild(steps);

            if (Array.isArray(plan.risks) && plan.risks.length > 0) {
                const risks = document.createElement("ul");
                risks.className = "plan-risks";

                plan.risks.forEach(risk => {
                    const riskItem = document.createElement("li");
                    riskItem.textContent = risk;
                    risks.appendChild(riskItem);
                });

                wrapper.appendChild(risks);
            }

            const buttons = document.createElement("div");
            buttons.className = "buttons";

            const execute = document.createElement("button");
            execute.className = "primary";
            execute.textContent = "Execute in Agent mode";
            execute.addEventListener("click", () => {
                // Real run state: the composer send button is disabled while a request is active.
                if (chatRunning) {
                    return;
                }

                const prompt = [
                    "Execute this plan step by step:",
                    "",
                    plan.summary ? plan.summary : "",
                    "",
                    ...plan.steps.map(
                        (step, index) =>
                            (index + 1) + ". " + step.title +
                            (Array.isArray(step.files) && step.files.length > 0
                                ? " (files: " + step.files.join(", ") + ")"
                                : "")
                    ),
                    "",
                    "Inspect the affected files first, then make the changes. Validate the result before finishing."
                ].filter(part => part !== "").join("\\n");

                modeSelect.value = "agent";
                syncModeTabs();
                modeSelect.dispatchEvent(new Event("change"));

                submitChat(prompt, "agent", [], "Execute plan: " + (plan.summary || "implementation steps"));
            });

            buttons.appendChild(execute);
            wrapper.appendChild(buttons);

            // Render inline within the assistant turn it belongs to, so
            // the plan appears as part of the conversation rather than as
            // a separate top-level task card.
            const scopeId =
                message && typeof message.messageId === "string"
                    ? message.messageId
                    : "";
            let owner = streamingAssistantElement;
            if (
                scopeId &&
                (!owner || owner.dataset.messageId !== scopeId)
            ) {
                owner = messageElementForId(scopeId);
            }
            if (owner) {
                const body = messageBody(owner);
                if (body) {
                    body.appendChild(wrapper);
                } else {
                    const actions = owner.querySelector(".message-actions");
                    if (actions && actions.parentNode === owner) {
                        owner.insertBefore(wrapper, actions);
                    } else {
                        owner.appendChild(wrapper);
                    }
                }
                autoScroll();
            } else {
                messages.appendChild(wrapper);
                autoScroll();
            }
        }

        // =========================================
        // ATTACHMENTS (PRD 7.7, FR-009)
        // =========================================

        let selectedAttachments = [];

        /**
         * Files the user tried to attach but that cannot be sent
         * (binary/unsupported type, over the size limit). Rendered as
         * red chips in the composer so failed attachments are visible
         * instead of only flashing a status message.
         */
        let rejectedAttachments = [];

        function formatFileSize(bytes) {
            if (bytes < 1024) {
                return bytes + " B";
            }

            if (bytes < 1024 * 1024) {
                return (bytes / 1024).toFixed(1) + " KB";
            }

            return (bytes / (1024 * 1024)).toFixed(1) + " MB";
        }

        function renderAttachments() {
            attachmentList.innerHTML = "";

            const buildChip = (label, className, onRemove) => {
                const chip = document.createElement("div");
                chip.className = "attachment-chip " + className;

                const name = document.createElement("span");
                name.className = "attachment-name";
                name.title = label;
                name.textContent = label;

                const remove = document.createElement("button");
                remove.type = "button";
                remove.className = "attachment-remove";
                remove.title = "Remove " + label;
                remove.setAttribute("aria-label", "Remove " + label);
                remove.textContent = "×";

                remove.addEventListener("click", onRemove);

                chip.appendChild(name);
                chip.appendChild(remove);
                attachmentList.appendChild(chip);
            };

            selectedAttachments.forEach((file, index) => {
                buildChip(
                    file.name + " (" + formatFileSize(file.size) + ")",
                    "",
                    () => {
                        selectedAttachments.splice(index, 1);
                        renderAttachments();
                    }
                );
            });

            rejectedAttachments.forEach((entry, index) => {
                buildChip(
                    entry.name + " (" + formatFileSize(entry.size) + ") — " + entry.reason,
                    "rejected",
                    () => {
                        rejectedAttachments.splice(index, 1);
                        renderAttachments();
                    }
                );
            });

            renderAttachmentWarning();
        }

        /**
         * Image understanding support for the selected model. The live
         * capability report wins when it matches the current selection;
         * otherwise fall back to tri-state model metadata. Missing
         * information is "unknown", never "unsupported".
         */
        function selectedModelVisionState() {
            const provider = activeProviderId || providerSelect.value;
            const model = modelSelect.value;

            if (
                currentCapabilityReport &&
                currentCapabilityReport.providerId === provider &&
                currentCapabilityReport.modelId === model &&
                currentCapabilityReport.capabilities
            ) {
                return currentCapabilityReport.capabilities.vision || "unknown";
            }

            const support = selectedModelVisionSupport();

            if (support === true) {
                return "supported";
            }

            if (support === false) {
                return "unsupported";
            }

            return "unknown";
        }

        /**
         * Informational image warning. It never disables the attachment
         * button, never removes an attachment, and never blocks sending.
         */
        function renderAttachmentWarning() {
            if (!attachmentWarningElement) {
                return;
            }

            const hasImages =
                Array.isArray(selectedAttachments) &&
                selectedAttachments.some(file => isImageFile(file));

            if (!hasImages) {
                attachmentWarningElement.textContent = "";
                attachmentWarningElement.classList.add("hidden");
                return;
            }

            const visionState = selectedModelVisionState();

            if (visionState === "supported") {
                attachmentWarningElement.textContent = "";
                attachmentWarningElement.classList.add("hidden");
                return;
            }

            attachmentWarningElement.textContent =
                visionState === "unsupported"
                    ? "Your selected model does not appear to support image understanding. The attached image may not be processed by this model. You can still continue."
                    : "Image understanding support is unknown for the selected model. The attached image may not be processed by this model. You can still continue.";

            attachmentWarningElement.classList.remove("hidden");
        }

        function addWorkspaceAttachment(attachment) {
            if (!attachment || typeof attachment.content !== "string") {
                setStatus("Could not add workspace file.");
                return;
            }

            const alreadySelected = selectedAttachments.some(
                selected =>
                    selected.name === attachment.name &&
                    selected.size === attachment.size &&
                    selected.path === attachment.path
            );

            if (!alreadySelected) {
                selectedAttachments.push(attachment);
            }

            renderAttachments();
        }

        const textFileExtensions = new Set([
            "txt", "md", "markdown", "json", "jsonc",
            "js", "jsx", "ts", "tsx", "mjs", "cjs",
            "css", "scss", "less", "html", "htm",
            "xml", "svg", "csv", "tsv", "yaml", "yml",
            "sql", "php", "py", "java", "c", "h",
            "cpp", "hpp", "cs", "go", "rs", "rb",
            "sh", "ps1", "bat", "cmd", "ini", "env",
            "toml", "conf", "config", "log"
        ]);

        function isTextFile(file) {
            if (file.type && file.type.startsWith("text/")) {
                return true;
            }

            const parts = file.name.toLowerCase().split(".");
            const extension = parts.length > 1 ? parts[parts.length - 1] : "";

            return textFileExtensions.has(extension);
        }

        const imageFileExtensions = new Set([
            "png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "ico"
        ]);

        function isImageFile(file) {
            if (file.type && file.type.startsWith("image/")) {
                return true;
            }

            const parts = file.name.toLowerCase().split(".");
            const extension = parts.length > 1 ? parts[parts.length - 1] : "";

            return imageFileExtensions.has(extension);
        }

        /**
         * Image-input support for the selected model.
         * true/false when the provider reports it, undefined when
         * support is unknown (the request is still attempted).
         */
        function selectedModelVisionSupport() {
            const selected = availableModels.find(
                model => model.name === modelSelect.value
            );

            if (!selected) {
                return undefined;
            }

            if (typeof selected.supportsVision === "boolean") {
                return selected.supportsVision;
            }

            if (
                Array.isArray(selected.capabilities) &&
                selected.capabilities.includes("vision")
            ) {
                return true;
            }

            return undefined;
        }

        function addFiles(files) {
            Array.from(files).forEach(file => {
                if (isImageFile(file)) {
                    if (file.size > 4 * 1024 * 1024) {
                        setStatus(file.name + " is too large. Maximum image size is 4 MB.");
                        rejectedAttachments.push({
                            name: file.name,
                            size: file.size,
                            reason: "too large (over 4 MB)"
                        });
                        return;
                    }

                    const alreadySelectedImage = selectedAttachments.some(
                        selected =>
                            selected.name === file.name &&
                            selected.size === file.size &&
                            selected.lastModified === file.lastModified
                    );

                    if (!alreadySelectedImage) {
                        selectedAttachments.push(file);
                    }

                    return;
                }

                if (file.size > 1024 * 1024) {
                    setStatus(file.name + " is too large. Maximum size is 1 MB.");
                    rejectedAttachments.push({
                        name: file.name,
                        size: file.size,
                        reason: "too large (over 1 MB)"
                    });
                    return;
                }

                if (!isTextFile(file)) {
                    setStatus(file.name + " is not a text or code file.");
                    rejectedAttachments.push({
                        name: file.name,
                        size: file.size,
                        reason: "not a text or code file"
                    });
                    return;
                }

                const alreadySelected = selectedAttachments.some(
                    selected =>
                        selected.name === file.name &&
                        selected.size === file.size &&
                        selected.lastModified === file.lastModified
                );

                if (!alreadySelected) {
                    selectedAttachments.push(file);
                }
            });

            renderAttachments();
        }

        function setAttachmentMenuOpen(open) {
            attachmentMenu.classList.toggle("hidden", !open);
            attachButton.classList.toggle("open", open);
            attachButton.setAttribute("aria-expanded", String(open));
        }

        attachButton.addEventListener("click", event => {
            event.stopPropagation();
            // Open when the menu is currently hidden. (Previously this
            // was inverted, so the + button could never open it.)
            setAttachmentMenuOpen(attachmentMenu.classList.contains("hidden"));
        });

        uploadFromComputer.addEventListener("click", event => {
            event.stopPropagation();
            setAttachmentMenuOpen(false);
            fileInput.click();
        });

        addFromWorkspace.addEventListener("click", event => {
            event.stopPropagation();
            setAttachmentMenuOpen(false);
            openWorkspaceDashboard();
        });

        fileInput.addEventListener("change", () => {
            if (fileInput.files) {
                addFiles(fileInput.files);
            }

            fileInput.value = "";
        });

        document.addEventListener("click", event => {
            const target = event.target;

            if (
                target instanceof Node &&
                !attachmentMenu.contains(target) &&
                !attachButton.contains(target)
            ) {
                setAttachmentMenuOpen(false);
            }
        });

        // Drag-and-drop and paste attachments (PRD 7.7).

        composer.addEventListener("dragover", event => {
            event.preventDefault();
            composer.classList.add("dragging");
        });

        composer.addEventListener("dragleave", () => {
            composer.classList.remove("dragging");
        });

        composer.addEventListener("drop", event => {
            event.preventDefault();
            composer.classList.remove("dragging");

            if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length > 0) {
                addFiles(event.dataTransfer.files);
            }
        });

        input.addEventListener("paste", event => {
            const files = event.clipboardData && event.clipboardData.files;

            if (files && files.length > 0) {
                event.preventDefault();
                addFiles(files);
            }
        });

        // =========================================
        // WORKSPACE DASHBOARD (PRD 7.7)
        // =========================================

        const workspaceDashboard = el("workspace-dashboard");
        const workspaceDashboardClose = el("workspace-dashboard-close");
        const workspaceDashboardSearch = el("workspace-dashboard-search");
        const workspaceFileList = el("workspace-file-list");
        const workspaceSelectionCount = el("workspace-selection-count");
        const workspaceAddSelected = el("workspace-add-selected");
        const workspaceDeleteSelected = el("workspace-delete-selected");
        const workspaceSelectAll = el("workspace-select-all");
        const workspaceSelectAllText = el("workspace-select-all-text");
        const workspaceClearSelection = el("workspace-clear-selection");

        let workspaceFiles = [];
        const workspaceSelectedPaths = new Set();

        // Anchor for shift-click range selection (index within the
        // currently visible/filtered list).
        let workspaceLastClickedIndex = -1;

        // True while the extension host is deleting the selected files.
        // Blocks duplicate requests until it answers.
        let workspaceDeleteInFlight = false;

        function formatWorkspaceSize(bytes) {
            if (bytes < 1024) return bytes + " B";
            if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
            return (bytes / (1024 * 1024)).toFixed(1) + " MB";
        }

        function visibleWorkspaceFiles() {
            const query = workspaceDashboardSearch.value.trim().toLowerCase();

            return workspaceFiles.filter(
                file => !query || file.path.toLowerCase().includes(query)
            );
        }

        function syncWorkspaceSelectAll() {
            const visible = visibleWorkspaceFiles();
            const selectedVisible = visible.filter(
                file => workspaceSelectedPaths.has(file.path)
            ).length;

            workspaceSelectAll.checked =
                visible.length > 0 && selectedVisible === visible.length;

            workspaceSelectAll.indeterminate =
                selectedVisible > 0 && selectedVisible < visible.length;

            workspaceSelectAllText.textContent =
                workspaceDashboardSearch.value.trim()
                    ? "Select all " + visible.length + " matching"
                    : "Select all (" + visible.length + ")";
        }

        function updateWorkspaceSelectionCount() {
            const count = workspaceSelectedPaths.size;
            workspaceSelectionCount.textContent = count + (count === 1 ? " file selected" : " files selected");

            const busy = workspaceDeleteInFlight;

            workspaceAddSelected.disabled = count === 0 || busy;
            workspaceDeleteSelected.disabled = count === 0 || busy;
            workspaceClearSelection.disabled = count === 0 || busy;
            workspaceSelectAll.disabled = busy;
            workspaceFileList.style.pointerEvents = busy ? "none" : "";
            workspaceFileList.setAttribute("aria-busy", busy ? "true" : "false");

            workspaceAddSelected.textContent = count === 0
                ? "Add Selected"
                : "Add " + count + (count === 1 ? " File" : " Files");

            workspaceDeleteSelected.textContent = count === 0
                ? "Delete Selected"
                : "Delete " + count + (count === 1 ? " File" : " Files");

            syncWorkspaceSelectAll();
        }

        function renderWorkspaceFiles() {
            workspaceFileList.innerHTML = "";
            const filtered = visibleWorkspaceFiles();

            if (filtered.length === 0) {
                const empty = document.createElement("div");
                empty.className = "workspace-empty";
                empty.textContent = workspaceFiles.length === 0
                    ? "No files found in the workspace."
                    : "No files match your search.";
                workspaceFileList.appendChild(empty);
            } else {
                filtered.forEach((file, index) => {
                    const row = document.createElement("label");
                    row.className = "workspace-file-row";
                    row.classList.toggle("selected", workspaceSelectedPaths.has(file.path));

                    const checkbox = document.createElement("input");
                    checkbox.type = "checkbox";
                    checkbox.checked = workspaceSelectedPaths.has(file.path);
                    checkbox.setAttribute("aria-label", "Select " + file.path);

                    checkbox.addEventListener("click", event => {
                        if (
                            event.shiftKey &&
                            workspaceLastClickedIndex !== -1
                        ) {
                            const from = Math.min(workspaceLastClickedIndex, index);
                            const to = Math.max(workspaceLastClickedIndex, index);
                            const select = checkbox.checked;

                            for (let position = from; position <= to; position++) {
                                const path = filtered[position].path;
                                if (select) workspaceSelectedPaths.add(path);
                                else workspaceSelectedPaths.delete(path);
                            }

                            workspaceLastClickedIndex = index;
                            renderWorkspaceFiles();
                            return;
                        }

                        workspaceLastClickedIndex = index;

                        if (checkbox.checked) workspaceSelectedPaths.add(file.path);
                        else workspaceSelectedPaths.delete(file.path);

                        row.classList.toggle("selected", checkbox.checked);
                        updateWorkspaceSelectionCount();
                    });

                    const pathLabel = document.createElement("span");
                    pathLabel.className = "workspace-file-path";
                    pathLabel.title = file.path;
                    pathLabel.textContent = file.path;

                    const size = document.createElement("span");
                    size.className = "workspace-file-size";
                    size.textContent = formatWorkspaceSize(file.size);

                    row.appendChild(checkbox);
                    row.appendChild(pathLabel);
                    row.appendChild(size);
                    workspaceFileList.appendChild(row);
                });
            }

            updateWorkspaceSelectionCount();
        }

        function openWorkspaceDashboard() {
            workspaceSelectedPaths.clear();
            workspaceLastClickedIndex = -1;
            workspaceDeleteInFlight = false;
            workspaceDashboardSearch.value = "";
            workspaceDashboard.classList.remove("hidden");
            workspaceFileList.innerHTML = '<div class="workspace-empty">Loading workspace files...</div>';
            updateWorkspaceSelectionCount();
            workspaceDashboardSearch.focus();
            vscode.postMessage({ type: "openWorkspaceDashboard" });
        }

        function closeWorkspaceDashboard() {
            workspaceDashboard.classList.add("hidden");
            workspaceSelectedPaths.clear();
            workspaceLastClickedIndex = -1;
            workspaceDeleteInFlight = false;
        }

        function selectAllVisibleWorkspaceFiles() {
            visibleWorkspaceFiles().forEach(
                file => workspaceSelectedPaths.add(file.path)
            );

            workspaceLastClickedIndex = -1;
            renderWorkspaceFiles();
        }

        function requestDeleteSelectedWorkspaceFiles() {
            if (workspaceDeleteInFlight) {
                return;
            }

            const paths = Array.from(workspaceSelectedPaths);

            if (paths.length === 0) {
                setStatus("Select at least one workspace file.");
                return;
            }

            workspaceDeleteInFlight = true;
            updateWorkspaceSelectionCount();
            setStatus(
                "Moving " + paths.length +
                (paths.length === 1 ? " file" : " files") +
                " to the Recycle Bin..."
            );

            vscode.postMessage({ type: "deleteWorkspaceFiles", paths });
        }

        workspaceDashboardClose.addEventListener("click", closeWorkspaceDashboard);

        workspaceDashboard.addEventListener("click", event => {
            if (event.target === workspaceDashboard) closeWorkspaceDashboard();
        });

        // Keyboard support: Escape closes, Ctrl/Cmd+A selects everything
        // currently shown, Delete removes the current selection.
        workspaceDashboard.addEventListener("keydown", event => {
            if (event.key === "Escape") {
                event.preventDefault();
                closeWorkspaceDashboard();
                return;
            }

            const target = event.target;
            const isTextInput =
                target instanceof HTMLInputElement ||
                target instanceof HTMLTextAreaElement ||
                target instanceof HTMLSelectElement;

            if (
                !isTextInput &&
                (event.ctrlKey || event.metaKey) &&
                event.key.toLowerCase() === "a"
            ) {
                event.preventDefault();
                selectAllVisibleWorkspaceFiles();
                return;
            }

            if (
                !isTextInput &&
                event.key === "Delete" &&
                workspaceSelectedPaths.size > 0
            ) {
                event.preventDefault();
                requestDeleteSelectedWorkspaceFiles();
            }
        });

        workspaceDashboardSearch.addEventListener("input", renderWorkspaceFiles);

        // Select/unselect every file currently shown (search-aware).
        workspaceSelectAll.addEventListener("change", () => {
            const visible = visibleWorkspaceFiles();

            visible.forEach(file => {
                if (workspaceSelectAll.checked) workspaceSelectedPaths.add(file.path);
                else workspaceSelectedPaths.delete(file.path);
            });

            workspaceLastClickedIndex = -1;
            renderWorkspaceFiles();
        });

        workspaceClearSelection.addEventListener("click", () => {
            if (workspaceDeleteInFlight) {
                return;
            }

            workspaceSelectedPaths.clear();
            workspaceLastClickedIndex = -1;
            renderWorkspaceFiles();
        });

        workspaceAddSelected.addEventListener("click", () => {
            const paths = Array.from(workspaceSelectedPaths);
            if (paths.length === 0) { setStatus("Select at least one workspace file."); return; }
            vscode.postMessage({ type: "addWorkspaceFiles", paths });
            closeWorkspaceDashboard();
        });

        workspaceDeleteSelected.addEventListener("click", requestDeleteSelectedWorkspaceFiles);

        // =========================================
        // PROVIDER CREDENTIALS DIRECTORY
        // =========================================

        function findDirectoryEntry(providerId) {
            return providerDirectoryProviders.find(
                entry => entry.id === providerId
            );
        }

        function setProviderFormMessage(message, kind) {
            providerFormMessage.textContent = message || "";
            providerFormMessage.classList.remove("ok", "error");

            if (kind === "ok") {
                providerFormMessage.classList.add("ok");
            } else if (kind === "error") {
                providerFormMessage.classList.add("error");
            }
        }

        function setProviderFormBusy(busy) {
            providerFormBusy = busy;
            providerSave.disabled = busy;
            providerRemove.disabled = busy;
            providerTest.disabled =
                busy || providerTestState === "testing";
        }

        function setProviderTestState(state) {
            providerTestState = state;

            const testing = state === "testing";

            providerTest.setAttribute(
                "aria-busy",
                testing ? "true" : "false"
            );
            providerTestSpinner.classList.toggle("hidden", !testing);
            providerTestLabel.textContent = testing
                ? "Testing..."
                : "Test connection";
            providerTest.disabled = testing || providerFormBusy;

            if (!testing) {
                providerTestRequestId = null;
                providerTestTarget = null;
            }
        }

        function resetProviderTestState() {
            providerTestRequestId = null;
            providerTestTarget = null;
            setProviderTestState("idle");
        }

        function providerTestTargetId() {
            return providerFormCreating
                ? "custom"
                : providerDirectorySelectedId;
        }

        function formatProviderTestResult(message) {
            const lines = [
                message.ok
                    ? "Connection successful."
                    : "Connection failed."
            ];

            if (message.endpoint) {
                lines.push("Endpoint: " + message.endpoint);
            }

            if (message.authentication) {
                lines.push(
                    "Authentication: " + message.authentication
                );
            }

            if (message.model) {
                const modelState =
                    message.modelStatus === "available"
                        ? "available"
                        : message.modelStatus === "missing"
                            ? "not found"
                            : "could not be verified";

                lines.push(
                    "Model: " +
                    message.model +
                    " (" +
                    modelState +
                    ")"
                );
            } else if (message.modelStatus === "not-checked") {
                lines.push("Model: not checked");
            }

            if (typeof message.responseTimeMs === "number") {
                lines.push(
                    "Response time: " +
                    Math.max(0, Math.round(message.responseTimeMs)) +
                    " ms"
                );
            }

            if (message.message) {
                lines.push(
                    (message.ok ? "Details: " : "Reason: ") +
                    message.message
                );
            }

            return lines.join("\\n");
        }

        function openProviderDirectoryPanel(providerId) {
            providerDirectoryOpen = true;
            providerDirectory.classList.remove("hidden");
            providerForm.classList.add("hidden");
            providerList.classList.remove("hidden");
            providerDirectorySelectedId = null;

            if (!providerDirectoryLoaded) {
                providerList.innerHTML =
                    '<div class="provider-empty">Loading providers...</div>';
            }

            vscode.postMessage({ type: "getProviderDirectory" });
            providerSearch.focus();

            if (providerId) {
                openProviderForm(providerId);
            }
        }

        function closeProviderDirectoryPanel() {
            providerDirectoryOpen = false;
            providerDirectory.classList.add("hidden");
            providerForm.classList.add("hidden");
            providerList.classList.remove("hidden");
            providerDirectorySelectedId = null;
            providerKey.value = "";
        }

        function renderProviderCategories() {
            providerCategories.innerHTML = "";

            providerDirectoryCategories.forEach(category => {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "provider-category";
                button.textContent = category.label;
                button.setAttribute("role", "tab");

                if (category.id === providerDirectoryCategory) {
                    button.classList.add("active");
                    button.setAttribute("aria-selected", "true");
                } else {
                    button.setAttribute("aria-selected", "false");
                }

                button.addEventListener("click", () => {
                    providerDirectoryCategory = category.id;
                    renderProviderCategories();
                    renderProviderList();
                });

                providerCategories.appendChild(button);
            });
        }

        function renderProviderList() {
            const query = providerDirectorySearch.trim().toLowerCase();

            const visible = providerDirectoryProviders.filter(entry => {
                if (
                    providerDirectoryCategory !== "all" &&
                    entry.category !== providerDirectoryCategory
                ) {
                    return false;
                }

                if (!query) {
                    return true;
                }

                return (
                    entry.name + " " +
                    entry.identifier + " " +
                    entry.description
                ).toLowerCase().includes(query);
            });

            providerList.innerHTML = "";

            if (visible.length === 0) {
                const empty = document.createElement("div");
                empty.className = "provider-empty";
                empty.textContent = providerDirectoryLoaded
                    ? "No providers match your search."
                    : "Loading providers...";
                providerList.appendChild(empty);
                return;
            }

            visible.forEach(entry => {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "provider-item";
                button.title = entry.description;
                button.setAttribute("role", "listitem");

                if (entry.isActive) {
                    button.classList.add("active-provider");
                }

                const logo = document.createElement("span");
                logo.className = "provider-logo";
                logo.textContent = entry.logo;
                logo.setAttribute("aria-hidden", "true");

                const body = document.createElement("span");
                body.className = "provider-item-body";

                const nameRow = document.createElement("span");
                nameRow.className = "provider-item-name";
                nameRow.textContent = entry.name;

                const status = document.createElement("span");
                status.className =
                    "provider-status " + entry.statusKind;
                status.textContent = entry.status;
                nameRow.appendChild(status);

                const identifier = document.createElement("span");
                identifier.className = "provider-item-identifier";
                identifier.textContent =
                    entry.identifier +
                    (entry.isActive ? " · active" : "");

                const description = document.createElement("div");
                description.className = "provider-item-description";
                description.textContent = entry.description;

                body.appendChild(nameRow);
                body.appendChild(identifier);
                body.appendChild(description);

                button.appendChild(logo);
                button.appendChild(body);

                button.addEventListener("click", () => {
                    openProviderForm(entry.id);
                });

                providerList.appendChild(button);
            });
        }

        function openProviderForm(providerId) {
            const entry = findDirectoryEntry(providerId);

            if (!entry) {
                return;
            }

            providerDirectorySelectedId = providerId;
            providerFormCreating = false;
            providerList.classList.add("hidden");
            providerForm.classList.remove("hidden");

            providerFormLogo.textContent = entry.logo;
            providerFormName.textContent = entry.name;
            providerFormIdentifier.textContent =
                entry.identifier + " · " + entry.categoryLabel;
            providerFormDescription.textContent = entry.description;

            const custom = entry.isCustom === true;
            providerNameLabel.classList.toggle("hidden", !custom);
            providerName.classList.toggle("hidden", !custom);
            providerName.value = custom ? entry.name : "";
            providerModelLabel.classList.toggle("hidden", !custom);
            providerModel.classList.toggle("hidden", !custom);
            providerModel.value = custom ? (entry.model || "") : "";
            providerDescriptionLabel.classList.toggle("hidden", !custom);
            providerDescriptionInput.classList.toggle("hidden", !custom);
            providerDescriptionInput.value = custom ? entry.description : "";
            providerEnabledRow.classList.toggle("hidden", !custom);
            providerEnabled.checked = entry.enabled !== false;
            providerSave.textContent = custom ? "Save Provider" : "Save";
            providerRemove.textContent = "Delete Provider";
            providerRemove.classList.add("danger");

            const showKey = entry.authMode === "api-key";
            const showEndpoint =
                entry.supportsEndpoint && entry.authMode !== "cli";

            providerKeyLabel.classList.toggle("hidden", !showKey);
            providerKeyRow.classList.toggle("hidden", !showKey);
            providerKey.value = "";
            providerKey.type = "password";
            providerKeyToggle.textContent = "Show";
            providerKey.placeholder = entry.hasStoredKey
                ? "A key is saved. Enter a new key to replace it."
                : entry.hasLegacyKey
                    ? "A legacy key is in settings. Enter it to store it securely."
                    : "Paste the API key";

            providerEndpointLabel.classList.toggle("hidden", !showEndpoint);
            providerEndpoint.classList.toggle("hidden", !showEndpoint);
            providerEndpoint.value = entry.baseUrl || "";
            providerEndpoint.placeholder =
                entry.defaultBaseUrl || "https://api.example.com/v1";

            if (entry.authMode === "cli") {
                providerEndpointNote.classList.remove("hidden");
                providerEndpointNote.textContent =
                    "The OpenCode CLI manages its own authentication. " +
                    "Install it and run 'opencode auth login', then test the connection here.";
            } else if (!entry.supportsEndpoint) {
                providerEndpointNote.classList.add("hidden");
            } else if (entry.usingDefaultEndpoint && entry.defaultBaseUrl) {
                providerEndpointNote.classList.remove("hidden");
                providerEndpointNote.textContent =
                    "Using the default endpoint. Edit it only for a proxy or self-hosted server.";
            } else if (entry.id === "custom") {
                providerEndpointNote.classList.remove("hidden");
                providerEndpointNote.textContent =
                    "Required. Enter the base URL of an OpenAI-compatible API.";
            } else {
                providerEndpointNote.classList.remove("hidden");
                providerEndpointNote.textContent =
                    "Leave the default unless you use a proxy.";
            }

            providerRemove.classList.remove("hidden");

            if (entry.docsUrl) {
                providerDocs.classList.remove("hidden");
                providerDocs.href = entry.docsUrl;
            } else {
                providerDocs.classList.add("hidden");
                providerDocs.removeAttribute("href");
            }

            setProviderFormBusy(false);
            resetProviderTestState();
            setProviderFormMessage(
                entry.configured
                    ? entry.status
                    : "Not configured yet."
            );
            providerKey.focus();
        }

        function openNewCustomProviderForm() {
            providerDirectorySelectedId = null;
            providerFormCreating = true;
            providerList.classList.add("hidden");
            providerForm.classList.remove("hidden");
            providerFormLogo.textContent = "CP";
            providerFormName.textContent = "New Custom Provider";
            providerFormIdentifier.textContent = "openai-compatible · Custom";
            providerFormDescription.textContent = "Add an independent OpenAI-compatible endpoint. Its API key is stored securely in VS Code SecretStorage.";
            providerNameLabel.classList.remove("hidden");
            providerName.classList.remove("hidden");
            providerName.value = "";
            providerModelLabel.classList.remove("hidden");
            providerModel.classList.remove("hidden");
            providerModel.value = "";
            providerDescriptionLabel.classList.remove("hidden");
            providerDescriptionInput.classList.remove("hidden");
            providerDescriptionInput.value = "";
            providerEnabledRow.classList.remove("hidden");
            providerEnabled.checked = true;
            providerKeyLabel.classList.remove("hidden");
            providerKeyRow.classList.remove("hidden");
            providerKey.value = "";
            providerKey.placeholder = "Paste the API key";
            providerEndpointLabel.classList.remove("hidden");
            providerEndpoint.classList.remove("hidden");
            providerEndpoint.value = "";
            providerEndpoint.placeholder = "https://api.example.com/v1";
            providerEndpointNote.classList.remove("hidden");
            providerEndpointNote.textContent = "The endpoint, provider name, and model are required. You can enter a model ID manually when model discovery is unavailable.";
            providerSave.textContent = "Save Provider";
            providerRemove.classList.add("hidden");
            providerRemove.classList.remove("danger");
            providerDocs.classList.add("hidden");
            closeProviderDeleteDialog();
            setProviderFormBusy(false);
            resetProviderTestState();
            setProviderFormMessage("");
            providerName.focus();
        }

        function closeProviderForm() {
            closeProviderDeleteDialog();
            providerDirectorySelectedId = null;
            providerFormCreating = false;
            providerForm.classList.add("hidden");
            providerList.classList.remove("hidden");
            providerKey.value = "";
            providerName.value = "";
            providerModel.value = "";
            providerDescriptionInput.value = "";
            setProviderFormBusy(false);
            resetProviderTestState();
            setProviderFormMessage("");
        }

        function selectedDirectoryEntry() {
            if (!providerDirectorySelectedId) {
                return null;
            }

            return findDirectoryEntry(providerDirectorySelectedId);
        }

        function saveProviderCredentials() {
            const entry = selectedDirectoryEntry();

            if (!entry && !providerFormCreating) {
                return;
            }

            if (providerFormCreating) {
                setProviderFormBusy(true);
                setProviderFormMessage("Saving custom provider...");
                vscode.postMessage({
                    type: "createCustomProvider",
                    name: providerName.value,
                    baseUrl: providerEndpoint.value,
                    apiKey: providerKey.value,
                    model: providerModel.value,
                    description: providerDescriptionInput.value,
                    enabled: providerEnabled.checked
                });
                return;
            }

            if (entry.isCustom) {
                setProviderFormBusy(true);
                setProviderFormMessage("Saving custom provider...");
                vscode.postMessage({
                    type: "updateCustomProvider",
                    providerId: entry.id,
                    name: providerName.value,
                    baseUrl: providerEndpoint.value,
                    apiKey: providerKey.value,
                    model: providerModel.value,
                    description: providerDescriptionInput.value,
                    enabled: providerEnabled.checked
                });
                return;
            }

            const payload = {
                type: "saveProviderCredentials",
                providerId: entry.id
            };

            if (entry.authMode === "api-key") {
                payload.apiKey = providerKey.value;
            }

            if (entry.supportsEndpoint && entry.authMode !== "cli") {
                payload.baseUrl = providerEndpoint.value;
            }

            setProviderFormBusy(true);
            setProviderFormMessage("Saving...");
            vscode.postMessage(payload);
        }

        function testProviderConnection() {
            const entry = selectedDirectoryEntry();

            if (!providerFormCreating && !entry) {
                setProviderFormMessage(
                    "Open a provider before testing the connection.",
                    "error"
                );
                return;
            }

            if (providerTestState === "testing") {
                return;
            }

            const target = providerFormCreating
                ? "custom"
                : entry.id;
            const requestId =
                "provider-test-" + (++providerTestSequence);
            const payload = {
                type: "testProviderConnection",
                requestId,
                providerId: target,
                unsaved: providerFormCreating
            };

            if (providerFormCreating) {
                payload.name = providerName.value;
                payload.baseUrl = providerEndpoint.value;
                payload.apiKey = providerKey.value;
                payload.model = providerModel.value;
            } else {
                if (entry.authMode === "api-key") {
                    payload.apiKey = providerKey.value;
                }

                if (
                    entry.supportsEndpoint &&
                    entry.authMode !== "cli"
                ) {
                    payload.baseUrl = providerEndpoint.value;
                }

                payload.model = providerModel.value;
            }

            providerTestRequestId = requestId;
            providerTestTarget = target;

            setProviderFormBusy(true);
            setProviderTestState("testing");
            setProviderFormMessage("Testing connection...");
            vscode.postMessage(payload);
        }

        function providerDeleteCandidates(entry) {
            return providerDirectoryProviders.filter(candidate => {
                if (candidate.id === entry.id) {
                    return false;
                }

                if (candidate.enabled === false) {
                    return false;
                }

                /*
                 * The built-in "custom" entry only has a registered
                 * provider instance once an endpoint has been saved.
                 */
                if (
                    candidate.id === "custom" &&
                    !(candidate.baseUrl || "").trim()
                ) {
                    return false;
                }

                return true;
            });
        }

        function closeProviderDeleteDialog() {
            providerDeleteTargetId = null;
            providerDeleteDialog.classList.add("hidden");
        }

        function openProviderDeleteDialog(entry) {
            providerDeleteTargetId = entry.id;
            providerDeleteMessage.textContent =
                "Are you sure you want to delete " +
                entry.name +
                "? This will remove its configuration and stored API credentials. This action cannot be undone.";

            const active = entry.isActive === true;
            const candidates = active
                ? providerDeleteCandidates(entry).sort(
                      (left, right) =>
                          Number(right.configured === true) -
                          Number(left.configured === true)
                  )
                : [];

            providerDeleteReplacement.innerHTML = "";
            providerDeleteReplacementRow.classList.toggle(
                "hidden",
                !active
            );

            if (active) {
                candidates.forEach(candidate => {
                    const option = document.createElement("option");
                    option.value = candidate.id;
                    option.textContent =
                        candidate.name +
                        (candidate.configured
                            ? ""
                            : " (not configured)");
                    providerDeleteReplacement.appendChild(option);
                });

                if (candidates.length === 0) {
                    providerDeleteReplacementNote.textContent =
                        "Add or enable another provider before deleting the active provider.";
                    providerDeleteConfirm.disabled = true;
                } else {
                    providerDeleteReplacementNote.textContent =
                        "The Agent Engine will use this provider for subsequent requests.";
                    providerDeleteConfirm.disabled = false;
                }
            } else {
                providerDeleteReplacementNote.textContent = "";
                providerDeleteConfirm.disabled = false;
            }

            providerDeleteDialog.classList.remove("hidden");
            providerDeleteCancel.focus();
        }

        function confirmProviderDeletion() {
            const entry = providerDeleteTargetId
                ? findDirectoryEntry(providerDeleteTargetId)
                : null;

            if (!entry) {
                closeProviderDeleteDialog();
                return;
            }

            const replacementProviderId = entry.isActive === true
                ? providerDeleteReplacement.value
                : undefined;

            if (entry.isActive === true && !replacementProviderId) {
                providerDeleteReplacementNote.textContent =
                    "Add or enable another provider before deleting the active provider.";
                providerDeleteConfirm.disabled = true;
                return;
            }

            closeProviderDeleteDialog();
            setProviderFormBusy(true);
            setProviderFormMessage("Deleting " + entry.name + "...");
            vscode.postMessage({
                type: "deleteProvider",
                providerId: entry.id,
                replacementProviderId
            });
        }

        function removeProviderCredentials() {
            const entry = selectedDirectoryEntry();

            if (!entry) {
                return;
            }

            openProviderDeleteDialog(entry);
        }

        function applyDirectoryEntry(entry) {
            if (!entry) {
                return;
            }

            const index = providerDirectoryProviders.findIndex(
                candidate => candidate.id === entry.id
            );

            if (index >= 0) {
                providerDirectoryProviders[index] = entry;
            } else {
                providerDirectoryProviders.push(entry);
            }

            renderProviderList();

            if (providerDirectorySelectedId === entry.id) {
                providerFormName.textContent = entry.name;
                providerFormIdentifier.textContent =
                    entry.identifier + " · " + entry.categoryLabel;
            }
        }

        providerDirectoryClose.addEventListener(
            "click",
            closeProviderDirectoryPanel
        );

        providerFormBack.addEventListener("click", closeProviderForm);
        providerAddCustom.addEventListener("click", openNewCustomProviderForm);

        providerSearch.addEventListener("input", () => {
            providerDirectorySearch = providerSearch.value;
            providerCategoryResetIfSearching();
            renderProviderList();
        });

        function providerCategoryResetIfSearching() {
            if (
                providerDirectorySearch.trim() &&
                providerDirectoryCategory !== "all"
            ) {
                providerDirectoryCategory = "all";
                renderProviderCategories();
            }
        }

        providerKeyToggle.addEventListener("click", () => {
            const show = providerKey.type === "password";
            providerKey.type = show ? "text" : "password";
            providerKeyToggle.textContent = show ? "Hide" : "Show";
        });

        providerSave.addEventListener("click", saveProviderCredentials);
        providerTest.addEventListener("click", testProviderConnection);
        providerRemove.addEventListener(
            "click",
            removeProviderCredentials
        );

        providerDeleteCancel.addEventListener(
            "click",
            closeProviderDeleteDialog
        );
        providerDeleteConfirm.addEventListener(
            "click",
            confirmProviderDeletion
        );
        providerDeleteDialog.addEventListener("click", event => {
            if (event.target === providerDeleteDialog) {
                closeProviderDeleteDialog();
            }
        });
        providerDeleteDialog.addEventListener("keydown", event => {
            if (event.key === "Escape") {
                event.preventDefault();
                closeProviderDeleteDialog();
            }
        });

        providerKey.addEventListener("keydown", event => {
            if (event.key === "Enter") {
                event.preventDefault();
                saveProviderCredentials();
            }
        });

        providerEndpoint.addEventListener("keydown", event => {
            if (event.key === "Enter") {
                event.preventDefault();
                saveProviderCredentials();
            }
        });

        document.addEventListener("keydown", event => {
            if (
                event.key === "Escape" &&
                providerDirectoryOpen
            ) {
                if (!providerForm.classList.contains("hidden")) {
                    closeProviderForm();
                } else {
                    closeProviderDirectoryPanel();
                }
            }
        });

        // =========================================
        // PROVIDER SELECTION (PRD 7.2, FR-003)
        // =========================================

        providerSelect.addEventListener("change", () => {
            const selectedProvider = providerSelect.value;

            if (!selectedProvider) {
                return;
            }

            providerSelect.disabled = true;
            setStatus("Switching provider...");

            vscode.postMessage({
                type: "setProvider",
                provider: selectedProvider
            });
        });

        // =========================================
        // MODE SELECTION (PRD 7.1, FR-002)
        // =========================================

        modeSelect.addEventListener("change", () => {
            syncModeTabs();
            updateModelAvailability();

            if (
                modeSelect.value === "agent" &&
                selectedModelSupportsTools === false &&
                !delegatedProvider
            ) {
                setStatus("Agent requires tool calling; this model does not support tools. Ask and Plan remain available.");
                return;
            }

            setStatus(
                modeSelect.value === "ask"
                    ? "Ask mode"
                    : modeSelect.value === "plan"
                        ? "Plan mode"
                        : "Agent mode"
            );
        });

        // =========================================
        // MODEL CAPABILITY DETECTION (PRD 8.1-8.6)
        // =========================================

        let availableModels = [];

        let selectedModelSupportsTools;

        // Delegated CLI providers (e.g. OpenCode) run their own
        // agent with their own tools, so extension-side tool
        // capability does not apply.
        let delegatedProvider = false;

        // Live capability detection state for the selected model.
        let activeProviderId = "";
        let currentCapabilityReport = null;
        let capabilityRequestId = 0;
        let capabilityLoading = false;
        let pendingCapabilityRefresh = false;

        function agentStatusSuffix() {
            if (delegatedProvider) {
                return "Agent ready (delegated to the provider's own agent)";
            }

            return selectedModelSupportsTools === false
                ? "Agent mode active; this model cannot use workspace tools"
                : selectedModelSupportsTools === true
                    ? "Agent ready"
                    : "Agent ready; tool support unverified";
        }

        function formatPrice(value) {
            return Number(value.toPrecision(3)).toString();
        }

        function modelCostLabel(model) {
            const cost = model?.cost;

            if (cost === "free") {
                return "Free";
            }

            if (cost === "paid") {
                const pricing = model?.pricing;

                if (
                    pricing &&
                    Number.isFinite(pricing.prompt) &&
                    Number.isFinite(pricing.completion)
                ) {
                    return "Paid ($" + formatPrice(pricing.prompt) +
                        " in / $" + formatPrice(pricing.completion) +
                        " out per 1M)";
                }

                return "Paid";
            }

            return "";
        }

        function modelOptionLabel(model) {
            const costLabel = modelCostLabel(model);

            if (delegatedProvider) {
                const base = model?.name ?? String(model);

                return costLabel ? base + " — " + costLabel : base;
            }

            const supportsTools = model?.supportsTools;

            const supportsVision =
                model?.supportsVision === true ||
                (Array.isArray(model?.capabilities) &&
                    model.capabilities.includes("vision"));

            const capabilityLabel =
                supportsTools === true
                    ? "Agent + Chat"
                    : supportsTools === false
                        ? "Chat only"
                        : "Tool support unknown";

            const labels = [costLabel, capabilityLabel];

            if (supportsVision) {
                labels.push("Vision");
            }

            return labels.filter(Boolean).length > 0
                ? model.name + " — " + labels.filter(Boolean).join(" · ")
                : model.name;
        }

        function capabilityBadge(label, state, tooltip) {
            const badge = document.createElement("span");
            badge.className = "capability-badge " + state;
            badge.textContent = label;
            badge.title = tooltip;
            badge.setAttribute("aria-label", label + ": " + tooltip);
            badge.dataset.capabilityState = state;
            return badge;
        }

        function renderCapabilityBadges() {
            if (!capabilitiesElement) {
                return;
            }

            capabilitiesElement.innerHTML = "";

            if (capabilityLoading) {
                capabilitiesElement.appendChild(
                    capabilityBadge(
                        "Checking...",
                        "loading",
                        "Detecting capabilities for the selected model..."
                    )
                );
                return;
            }

            const report = currentCapabilityReport;

            if (!report || !report.capabilities) {
                return;
            }

            const definitions = [
                { name: "vision", label: "Vision", description: "Supports image input" },
                { name: "tools", label: "Tools", description: "Supports function/tool calling" },
                { name: "thinking", label: "Thinking", description: "Supports reasoning" },
                { name: "audio", label: "Audio", description: "Supports audio processing" },
                { name: "text", label: "Text", description: "Supports text processing" }
            ];

            const unknownLabels = [];

            definitions.forEach(definition => {
                const state = report.capabilities[definition.name] || "unknown";

                if (state === "supported") {
                    capabilitiesElement.appendChild(
                        capabilityBadge(
                            definition.label,
                            "supported",
                            definition.label + ": " + definition.description
                        )
                    );
                } else if (state === "unknown") {
                    unknownLabels.push(definition.label);
                } else if (definition.name === "vision") {
                    capabilitiesElement.appendChild(
                        capabilityBadge(
                            "No vision",
                            "unsupported",
                            "This model does not appear to report image-input support. You can still attach images; the attached image may not be processed by this model."
                        )
                    );
                } else if (definition.name === "tools") {
                    capabilitiesElement.appendChild(
                        capabilityBadge(
                            "No tools",
                            "unsupported",
                            "This model does not report function/tool-calling support. Ask and Plan modes remain available; Agent mode requires tool calling."
                        )
                    );
                }
            });

            if (unknownLabels.length > 0) {
                const detail = report.error
                    ? report.error + " "
                    : "";

                capabilitiesElement.appendChild(
                    capabilityBadge(
                        "Unknown",
                        "unknown",
                        detail +
                            "Unknown capabilities: " +
                            unknownLabels.join(", ") +
                            ". Image attachment remains available for every model."
                    )
                );
            }
        }

        function requestModelCapabilities(options) {
            const provider = activeProviderId || providerSelect.value;
            const model = modelSelect.value;

            capabilityRequestId += 1;
            const requestId = capabilityRequestId;

            currentCapabilityReport = null;
            capabilityLoading = Boolean(provider && model);

            if (!provider || !model) {
                renderCapabilityBadges();
                renderAttachmentWarning();
                return;
            }

            renderCapabilityBadges();
            renderAttachmentWarning();

            vscode.postMessage({
                type: "getModelCapabilities",
                provider: provider,
                model: model,
                requestId: requestId,
                forceRefresh: Boolean(options && options.forceRefresh)
            });
        }

        function buildModelOption(model, selectedModel) {
            const option = document.createElement("option");
            option.value = model.name;
            option.textContent = modelOptionLabel(model);
            option.selected = model.name === selectedModel;

            return option;
        }

        // Free / paid separation, applied to every provider. Groups
        // appear only when a list mixes classifications; a uniform
        // list (e.g. all-local Ollama models) renders flat.

        const COST_GROUPS = [
            { cost: "free", label: "Free models" },
            { cost: "paid", label: "Paid models" },
            { cost: "unknown", label: "Other models" }
        ];

        function renderModelOptions(filter, selectedModel) {
            modelSelect.innerHTML = "";

            const query = (filter || "").trim().toLowerCase();

            // The filter also matches cost keywords ("free", "paid").
            const visible = availableModels.filter(
                model => {
                    if (!query) {
                        return true;
                    }

                    const supportsVision =
                        model.supportsVision === true ||
                        (Array.isArray(model.capabilities) &&
                            model.capabilities.includes("vision"));

                    const haystack = [
                        model.name,
                        String(model.cost ?? "unknown"),
                        ...(supportsVision ? ["vision", "image"] : [])
                    ].join(" ").toLowerCase();

                    return haystack.includes(query);
                }
            );

            if (visible.length === 0) {
                const emptyOption = document.createElement("option");
                emptyOption.textContent = query
                    ? 'No models match "' + query + '"'
                    : "No models found";
                modelSelect.appendChild(emptyOption);
                modelSelect.disabled = true;
                return 0;
            }

            const mixedCosts = new Set(
                visible.map(model => model.cost ?? "unknown")
            ).size > 1;

            if (!mixedCosts) {
                visible.forEach(model =>
                    modelSelect.appendChild(buildModelOption(model, selectedModel))
                );
            } else {
                COST_GROUPS.forEach(group => {
                    const members = visible.filter(
                        model => (model.cost ?? "unknown") === group.cost
                    );

                    if (members.length === 0) {
                        return;
                    }

                    const optgroup = document.createElement("optgroup");
                    optgroup.label = group.label;

                    members.forEach(model =>
                        optgroup.appendChild(buildModelOption(model, selectedModel))
                    );

                    modelSelect.appendChild(optgroup);
                });
            }

            modelSelect.disabled = false;
            return visible.length;
        }

        function loadModels(forceRefresh) {
            if (forceRefresh === true) {
                pendingCapabilityRefresh = true;
            }

            modelSelect.disabled = true;
            modelSelect.innerHTML = "";

            const loadingOption = document.createElement("option");
            loadingOption.textContent = "Loading models...";
            modelSelect.appendChild(loadingOption);

            capabilityRequestId += 1;
            currentCapabilityReport = null;
            capabilityLoading = true;
            renderCapabilityBadges();

            setStatus("Loading provider models...");
            vscode.postMessage({
                type: "getModels",
                forceRefresh: forceRefresh === true
            });
        }

        function populateModels(models, selectedModel) {
            if (!Array.isArray(models) || models.length === 0) {
                availableModels = [];
                renderModelOptions("", "");
                selectedModelSupportsTools = undefined;
                capabilityLoading = false;
                currentCapabilityReport = null;
                renderCapabilityBadges();
                renderAttachmentWarning();
                setStatus("No models found for this provider");
                return;
            }

            availableModels = models;

            let effectiveModel = selectedModel;

            if (!models.some(model => model.name === selectedModel) && models[0]) {
                effectiveModel = models[0].name;
            }

            renderModelOptions("", effectiveModel);

            const effectiveDetails = models.find(model => model.name === effectiveModel);
            selectedModelSupportsTools = effectiveDetails?.supportsTools;

            requestModelCapabilities({
                forceRefresh: pendingCapabilityRefresh
            });
            pendingCapabilityRefresh = false;

            setStatus(
                modeSelect.value === "agent"
                    ? agentStatusSuffix()
                    : modeSelect.value === "plan"
                        ? "Plan ready"
                        : "Ask ready"
            );
        }

        function updateModelAvailability() {
            if (Array.isArray(availableModels) && availableModels.length > 0) {
                const selectedName = modelSelect.value;
                const selectedDetails = availableModels.find(model => model.name === selectedName);

                selectedModelSupportsTools = selectedDetails?.supportsTools;
            }

            renderAttachmentWarning();

            setStatus(
                modeSelect.value === "agent"
                    ? agentStatusSuffix()
                    : modeSelect.value === "plan"
                        ? "Plan ready"
                        : "Ask ready"
            );
        }

        modelSelect.addEventListener("change", () => {
            const selectedModel = modelSelect.value;

            if (!selectedModel) {
                return;
            }

            const selectedDetails = availableModels.find(model => model.name === selectedModel);
            selectedModelSupportsTools = selectedDetails?.supportsTools;

            modelSelect.disabled = true;
            setStatus("Switching model...");

            vscode.postMessage({
                type: "setModel",
                model: selectedModel
            });
        });

        refreshModelsButton.addEventListener("click", () => loadModels(true));

        apiKeyButton.addEventListener("click", () => {
            openProviderDirectoryPanel();
        });

        newChatButton.addEventListener("click", () => {
            vscode.postMessage({ type: "newChat" });
        });

        welcomeProviderButton.addEventListener("click", () => {
            openProviderDirectoryPanel();
        });

        welcomeModelsButton.addEventListener("click", () => loadModels(true));

        // =========================================
        // SEND (PRD 7.7)
        // =========================================

        let streamingAssistantElement = null;

        let streamingAssistantContent = "";

        let streamingTextPart = null;

        let inlineToolEntries = new Map();

        let activeAssistantMessageId = null;

        let activeTurnId = null;

        // Activities collected during the current assistant turn. They are
        // rendered inline within the assistant message card (like Copilot's
        // trace) instead of as separate timeline entries, so each turn stays
        // a single conversational card.
        let pendingActivities = [];

        let chatRunning = false;

        // Live task snapshot and elapsed-time tracking for the
        // execution status bar. Both update in place as progress
        // messages stream in, without any page refresh.
        let latestSnapshot = null;

        let lastExecutionState = null;

        let runStartedAt = 0;

        let elapsedTimer = null;

        let wasRunning = false;

        function formatElapsed(milliseconds) {
            const seconds = Math.max(0, Math.floor(milliseconds / 1000));

            if (seconds < 60) {
                return seconds + "s";
            }

            const minutes = Math.floor(seconds / 60);
            const rest = seconds % 60;

            return minutes + "m " + rest + "s";
        }

        function stopElapsedTimer() {
            if (elapsedTimer) {
                clearInterval(elapsedTimer);
                elapsedTimer = null;
            }
        }

        function elapsedSeconds() {
            if (!runStartedAt) {
                return 0;
            }

            return Math.max(
                0,
                Math.floor(
                    (Date.now() - runStartedAt) / 1000
                )
            );
        }

        /** Read a File as raw base64 (no data URL prefix). */
        function readImageAsBase64(file) {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();

                reader.onload = () => {
                    const dataUrl = String(reader.result || "");
                    const commaIndex = dataUrl.indexOf(",");

                    if (!dataUrl.startsWith("data:") || commaIndex < 0) {
                        reject(new Error("Could not read image data."));
                        return;
                    }

                    resolve(dataUrl.slice(commaIndex + 1));
                };

                reader.onerror = () => {
                    reject(new Error("Could not read image data."));
                };

                reader.readAsDataURL(file);
            });
        }

        async function send() {
            if (chatRunning) {
                return;
            }

            const content = input.value.trim();

            if (!content && selectedAttachments.length === 0) {
                return;
            }

            /*
             * Images are never blocked here. When vision support is
             * unsupported or unknown the composer displays an
             * informational warning, and the user can still continue;
             * the engine omits unsupported base64 payloads while keeping
             * the attachment reference in the prompt.
             */
            setStatus("Preparing attachments...");

            let attachments = [];

            try {
                attachments = await Promise.all(
                    selectedAttachments.map(async file => {
                        if (typeof file.content === "string") {
                            return {
                                name: file.name,
                                type: file.type,
                                size: file.size,
                                content: file.content,
                                encoding: "text"
                            };
                        }

                        if (isImageFile(file)) {
                            return {
                                name: file.name,
                                type: file.type,
                                size: file.size,
                                content: await readImageAsBase64(file),
                                encoding: "base64"
                            };
                        }

                        return {
                            name: file.name,
                            type: file.type,
                            size: file.size,
                            content: await file.text(),
                            encoding: "text"
                        };
                    })
                );
            } catch (error) {
                setStatus("Could not read attachment");
                return;
            }

            const displayContent =
                content ||
                (attachments.length === 1
                    ? "Attached file: " + attachments[0].name
                    : "Attached " + attachments.length + " files");

            const mode = modeSelect.value;

            input.value = "";

            submitChat(content, mode, attachments, displayContent);
        }

        function submitChat(rawContent, mode, attachments, displayContent, options) {
            if (chatRunning) {
                return;
            }

            const skipUserBubble = Boolean(options && options.skipUserBubble);
            const turnId = randomUUID();
            const userMessageId = randomUUID();
            const assistantMessageId = randomUUID();
            const timestamp = Date.now();

            if (!skipUserBubble) {
                addMessage("user", displayContent, {
                    messageId: userMessageId,
                    turnId,
                    timestamp
                });
            }

            // Remembered for the Regenerate action (PRD 3.4).
            lastUserPrompt = {
                raw: rawContent,
                mode: mode,
                attachments: attachments,
                display: displayContent
            };

            streamingAssistantElement = null;
            streamingAssistantContent = "";
            streamingTextPart = null;
            inlineToolEntries = new Map();
            activeAssistantMessageId = assistantMessageId;
            activeTurnId = turnId;
            streamRenderQueued = false;

            selectedAttachments = [];
            rejectedAttachments = [];
            renderAttachments();

            setStatus("Thinking...");
            setRunning(true);

            clearActivityTimeline();

            /*
             * Create the single stable assistant placeholder before the
             * host starts the run. Every chunk, tool activity, reset and
             * terminal event carries this messageId and updates this same
             * DOM element instead of recreating a message per chunk.
             */
            ensureAssistantTurn({
                messageId: assistantMessageId,
                turnId,
                timestamp
            });

            vscode.postMessage({
                type: "chat",
                mode: mode,
                content: rawContent,
                attachments: attachments,
                turnId: turnId,
                userMessageId: userMessageId,
                assistantMessageId: assistantMessageId
            });
        }

        sendButton.addEventListener("click", () => {
            if (chatRunning) {
                sendButton.disabled = true;
                sendButton.textContent = "Stopping…";
                setStatus("Canceling...");
                vscode.postMessage({ type: "cancelChat" });
                return;
            }

            send();
        });

        pauseButton.addEventListener("click", () => {
            pauseButton.disabled = true;
            setStatus("Pausing...");
            vscode.postMessage({ type: "pauseChat" });
        });

        resumeCheckpointButton.addEventListener("click", () => {
            setStatus("Resuming...");
            setRunning(true);
            vscode.postMessage({ type: "resumeCheckpoint" });
        });

        autoContinuationToggle.addEventListener("change", () => {
            vscode.postMessage({
                type: "setAutoContinuation",
                enabled: autoContinuationToggle.checked
            });
        });

        executionSettingsButton.addEventListener("click", () => {
            vscode.postMessage({ type: "configureExecution" });
        });

        function autoResizeInput() {
            input.style.height = "auto";
            input.style.height = Math.min(input.scrollHeight, 200) + "px";
        }

        input.addEventListener("input", autoResizeInput);

        input.addEventListener("keydown", event => {
            if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                send();
                input.style.height = "";
            }
        });

        // =========================================
        // EXTENSION MESSAGES (unchanged contract)
        // =========================================

        window.addEventListener("message", event => {
            const message = event.data;

            if (message.type === "executeChat") {
                const text =
                    typeof message.text === "string"
                        ? message.text.trim()
                        : "";

                if (text) {
                    input.value = text;
                    void send();
                }
                return;
            }

            if (message.type === "permissionState") {
                setPermissionState(
                    message.mode,
                    message.sandbox
                );
                return;
            }

            if (message.type === "executionState") {
                renderExecutionState(message);
                return;
            }

            if (message.type === "progressUpdate") {
                // Task-log style updates stay out of the primary response.
                // Real tool progress arrives as structured activityEvent
                // entries and renders inline inside the assistant turn.
                return;
            }

            if (message.type === "liveActivitySnapshot") {
                // Keep the snapshot for the compact background-command
                // bar, but never render a task card / live-activity panel
                // as the primary assistant response.
                latestLiveSnapshot = message.snapshot || null;
                renderBackgroundOpsBar(message.snapshot);
                return;
            }

            if (message.type === "activityEvent") {
                handleInlineToolEvent(message.event, message);
                return;
            }

            if (message.type === "turnStart") {
                const turnMessageId =
                    message.messageId || message.assistantMessageId;
                if (
                    streamingAssistantElement &&
                    turnMessageId &&
                    streamingAssistantElement.dataset.messageId !==
                        turnMessageId
                ) {
                    // A new turn (for example a resumed checkpoint) owns a
                    // fresh assistant message. Never append its chunks to
                    // the previous turn's element.
                    streamingAssistantElement = null;
                    resetActiveStreamParts();
                }
                if (!streamingAssistantElement) {
                    ensureAssistantTurn({
                        messageId: turnMessageId,
                        turnId: message.turnId,
                        timestamp: message.timestamp
                    });
                    setRunning(true);
                }
                if (turnMessageId) {
                    activeAssistantMessageId = turnMessageId;
                }
                if (message.turnId) {
                    activeTurnId = message.turnId;
                }
                return;
            }

            if (message.type === "backgroundCommandOutput") {
                const out = message.output;
                if (out) {
                    commandOutputTitle.textContent = out.command || "Command Output";
                    commandOutputMeta.textContent =
                        (out.cwd ? out.cwd + " · " : "") +
                        out.status +
                        (typeof out.exitCode === "number" ? " (exit " + out.exitCode + ")" : "") +
                        " · " +
                        formatElapsed(out.durationMs || 0);
                    const combined = [
                        out.stdout ? "=== stdout ===\\n" + out.stdout : "",
                        out.stderr ? "=== stderr ===\\n" + out.stderr : "",
                        out.error ? "=== error ===\\n" + out.error : ""
                    ].filter(Boolean).join("\\n\\n");
                    commandOutputPre.textContent = combined || "(No output produced)";
                    commandOutputModal.classList.remove("hidden");
                }
                return;
            }

            if (message.type === "streamReset") {
                if (
                    message.messageId &&
                    streamingAssistantElement &&
                    streamingAssistantElement.dataset.messageId !==
                        message.messageId
                ) {
                    return;
                }
                resetActiveStreamText();
                return;
            }

            if (message.type === "progress") {
                latestSnapshot = message.snapshot || null;
                renderExecutionState(lastExecutionState);
                return;
            }

            if (message.type === "approvalRequest") {
                addApprovalCard(message.request);
                return;
            }

            if (message.type === "workspaceFiles") {
                workspaceFiles = Array.isArray(message.files) ? message.files : [];
                renderWorkspaceFiles();
                return;
            }

            if (message.type === "conversation") {
                const history = Array.isArray(message.messages) ? message.messages : [];

                if (message.reset || history.length > 0) {
                    resetTurnViewState();
                    messages.innerHTML = "";
                    thinkingElement = null;
                    lastActivityKey = "";
                    lastActivityElement = null;
                    latestSnapshot = null;
                }

                history.forEach(item => {
                    if (
                        (item.role === "user" || item.role === "assistant") &&
                        typeof item.content === "string"
                    ) {
                        addMessage(item.role, item.content, {
                            messageId: item.id,
                            turnId: item.turnId,
                            timestamp: item.timestamp
                        });
                    }
                });

                applyChangedFiles(message.changedFiles);
                return;
            }

            if (message.type === "sessions") {
                applySessions(message.sessions, message.activeSessionId);
                return;
            }

            if (message.type === "mcpStatus") {
                const statuses = Array.isArray(message.statuses) ? message.statuses : [];

                if (statuses.length === 0) {
                    mcpStatusElement.classList.add("hidden");
                    return;
                }

                const connected = statuses.filter(status => status.connected);
                const tools = connected.reduce(
                    (sum, status) => sum + (status.toolCount || 0), 0
                );

                const failed = statuses.filter(status => status.enabled && !status.connected);

                mcpStatusElement.classList.remove("hidden");

                if (connected.length === 0) {
                    mcpStatusElement.textContent = "MCP: offline";
                    mcpStatusElement.className = "mcp-status error";
                } else if (failed.length > 0) {
                    mcpStatusElement.textContent = "MCP: " + tools + " tools (" + failed.length + " down)";
                    mcpStatusElement.className = "mcp-status error";
                } else {
                    mcpStatusElement.textContent = "MCP: " + tools + " tools";
                    mcpStatusElement.className = "mcp-status ok";
                }

                // Tooltip carries the real per-server detail.
                mcpStatusElement.title = statuses.map(status =>
                    status.name + ": " +
                    (status.connected
                        ? status.toolCount + " tool(s)"
                        : "offline" + (status.error ? " — " + status.error : ""))
                ).join("\\n");

                return;
            }

            if (message.type === "reaStatus") {
                renderReaStatus(message.status, message.provider);
                return;
            }

            if (message.type === "reaError") {
                addMessage("error", message.message || "REA operation failed.");
                setStatus("REA error");
                return;
            }

            if (message.type === "phpStatus") {
                renderPhpStatus(message.status, message.provider);
                return;
            }

            if (message.type === "phpError") {
                addMessage("error", message.message || "PHP operation failed.");
                setStatus("PHP error");
                return;
            }

            if (message.type === "conversationCleared") {
                resetTurnViewState();
                messages.innerHTML = "";
                thinkingElement = null;
                lastActivityKey = "";
                lastActivityElement = null;
                latestSnapshot = null;
                addMessage("assistant", "LocalSatur AI is ready. Ask me to inspect, understand, modify, or verify your project.");
                setStatus("Ready");
                applyChangedFiles(message.changedFiles);
                return;
            }

            if (message.type === "changedFiles") {
                applyChangedFiles(message.changedFiles);
                return;
            }

            if (message.type === "workspaceFilesDeleted") {
                const deleted = Array.isArray(message.paths) ? message.paths : [];
                workspaceDeleteInFlight = false;
                workspaceFiles = workspaceFiles.filter(file => !deleted.includes(file.path));
                deleted.forEach(path => workspaceSelectedPaths.delete(path));
                renderWorkspaceFiles();

                if (deleted.length > 0) {
                    setStatus(
                        deleted.length === 1
                            ? "Moved " + deleted[0] + " to the Recycle Bin."
                            : "Moved " + deleted.length + " files to the Recycle Bin."
                    );
                }
                return;
            }

            if (message.type === "workspaceDeleteCancelled") {
                workspaceDeleteInFlight = false;
                updateWorkspaceSelectionCount();
                setStatus("Delete canceled.");
                return;
            }

            if (message.type === "workspaceAttachment") {
                addWorkspaceAttachment(message.attachment);
                setStatus("Added " + (message.attachment?.name ?? "workspace file"));
                return;
            }

            if (message.type === "attachmentError") {
                workspaceDeleteInFlight = false;
                updateWorkspaceSelectionCount();
                setStatus(message.message || "Attachment operation failed.");
                return;
            }

            if (message.type === "workspace") {
                const info = message.workspace;
                const projectName =
                    info?.name ||
                    (info?.root ? info.root.split(/[\\\\/]/).filter(Boolean).pop() : "");
                const projectNameEl = document.getElementById("project-name");
                if (projectNameEl) {
                    if (projectName) {
                        projectNameEl.textContent = "LocalSatur AI workspace";
                        projectNameEl.classList.add("has-project");
                        projectNameEl.title =
                            "Active Project: " +
                            projectName +
                            (info?.root ? " (" + info.root + ")" : "");
                    } else {
                        projectNameEl.textContent = "LocalSatur AI workspace";
                        projectNameEl.classList.remove("has-project");
                        projectNameEl.title = "No workspace folder open";
                    }
                }
                return;
            }

            if (message.type === "providers") {
                providerSelect.innerHTML = "";

                if (!Array.isArray(message.providers) || message.providers.length === 0) {
                    const option = document.createElement("option");
                    option.value = "";
                    option.textContent = "No providers available";
                    providerSelect.appendChild(option);
                    providerSelect.disabled = true;
                    setStatus("No AI providers available");
                    return;
                }

                message.providers.forEach(provider => {
                    const option = document.createElement("option");
                    option.value = provider.id;
                    option.textContent = provider.name;
                    option.selected = provider.id === message.selectedProvider;
                    providerSelect.appendChild(option);
                });

                providerSelect.disabled = false;

                const selected = message.providers.find(
                    provider => provider.id === message.selectedProvider
                );

                if (providerDirectoryProviders.length > 0) {
                    providerDirectoryProviders = providerDirectoryProviders.map(
                        entry => Object.assign({}, entry, {
                            isActive: entry.id === message.selectedProvider
                        })
                    );

                    if (providerDirectoryOpen) {
                        renderProviderList();
                    }
                }

                setStatus("Provider: " + (selected?.name ?? message.selectedProvider));
                return;
            }

            if (message.type === "openProviderDirectory") {
                openProviderDirectoryPanel();
                return;
            }

            if (message.type === "providerDirectory") {
                providerDirectoryLoaded = true;
                providerDirectoryProviders = Array.isArray(message.providers)
                    ? message.providers
                    : [];
                providerDirectoryCategories = Array.isArray(message.categories)
                    ? message.categories
                    : [];

                renderProviderCategories();
                renderProviderList();
                return;
            }

            if (message.type === "providerDirectoryError") {
                providerDirectoryLoaded = true;
                providerList.innerHTML = "";

                const empty = document.createElement("div");
                empty.className = "provider-empty";
                empty.textContent =
                    "Could not load providers: " +
                    (message.message || "unknown error");
                providerList.appendChild(empty);
                return;
            }

            if (message.type === "providerCredentialSaved") {
                applyDirectoryEntry(message.entry);
                providerKey.value = "";
                setProviderFormBusy(false);
                setProviderFormMessage(
                    message.message || "Saved.",
                    "ok"
                );

                if (providerDirectorySelectedId) {
                    const saved = findDirectoryEntry(
                        providerDirectorySelectedId
                    );

                    if (saved) {
                        providerKey.placeholder = saved.hasStoredKey
                            ? "A key is saved. Enter a new key to replace it."
                            : "Paste the API key";
                        providerEndpointNote.textContent =
                            saved.authMode === "cli"
                                ? providerEndpointNote.textContent
                                : saved.usingDefaultEndpoint && saved.defaultBaseUrl
                                    ? "Using the default endpoint. Edit it only for a proxy or self-hosted server."
                                    : "Endpoint saved.";
                    }
                }
                return;
            }

            if (message.type === "customProviderSaved") {
                applyDirectoryEntry(message.entry);
                providerKey.value = "";
                setProviderFormBusy(false);
                setProviderFormMessage(
                    message.message || "Custom provider saved.",
                    "ok"
                );

                if (message.created && message.entry) {
                    providerFormCreating = false;
                    providerDirectorySelectedId = message.entry.id;
                    openProviderForm(message.entry.id);
                    setProviderFormMessage(
                        message.message || "Custom provider saved.",
                        "ok"
                    );
                }
                return;
            }

            if (
                message.type === "customProviderDeleted" ||
                message.type === "providerDeleted"
            ) {
                providerDirectoryProviders = providerDirectoryProviders.filter(
                    entry => entry.id !== message.providerId
                );
                closeProviderForm();
                renderProviderList();
                setProviderFormBusy(false);

                if (message.activeProviderChanged && message.activeProviderId) {
                    providerSelect.value = message.activeProviderId;
                }

                setStatus(
                    message.message || "Provider deleted."
                );
                return;
            }

            if (message.type === "providerCredentialRemoved") {
                applyDirectoryEntry(message.entry);
                providerKey.value = "";
                setProviderFormBusy(false);
                setProviderFormMessage(
                    message.message || "Credentials removed.",
                    "ok"
                );
                return;
            }

            if (message.type === "providerCredentialError") {
                setProviderFormBusy(false);
                setProviderFormMessage(
                    message.message || "Could not save credentials.",
                    "error"
                );
                return;
            }

            if (message.type === "providerTestResult") {
                const currentTarget = providerTestTargetId();

                /*
                 * Match by request and provider so a late response
                 * can never render against a different form. Legacy
                 * payloads without a requestId are still matched by
                 * provider id.
                 */
                if (!providerTestRequestId || !providerTestTarget) {
                    return;
                }

                if (
                    message.requestId &&
                    message.requestId !== providerTestRequestId
                ) {
                    return;
                }

                if (
                    message.providerId !== providerTestTarget ||
                    currentTarget !== providerTestTarget
                ) {
                    return;
                }

                setProviderFormBusy(false);
                setProviderTestState(
                    message.ok ? "success" : "error"
                );
                setProviderFormMessage(
                    formatProviderTestResult(message),
                    message.ok ? "ok" : "error"
                );
                return;
            }

            if (message.type === "providerSelected") {
                providerSelect.value = message.provider;
                providerSelect.disabled = false;
                activeProviderId = message.provider;
                capabilityRequestId += 1;
                currentCapabilityReport = null;
                capabilityLoading = true;
                renderCapabilityBadges();
                renderAttachmentWarning();
                setStatus("Provider: " + (message.name ?? message.provider));
                loadModels();
                return;
            }

            if (message.type === "setProviderApiKey") {
                vscode.commands.executeCommand("localsatur.setProviderApiKey");
                return;
            }

            if (message.type === "providerError") {
                providerSelect.disabled = false;
                setStatus("Provider error");
                addMessage("error", message.message);
                return;
            }

            if (message.type === "models") {
                activeProviderId = message.provider || providerSelect.value;
                delegatedProvider = message.provider === "opencode";
                populateModels(message.models, message.selectedModel);
                return;
            }

            if (message.type === "modelCapabilities") {
                if (
                    typeof message.requestId === "number" &&
                    message.requestId !== capabilityRequestId
                ) {
                    return;
                }

                if (
                    message.provider !== (activeProviderId || providerSelect.value) ||
                    message.model !== modelSelect.value
                ) {
                    return;
                }

                capabilityLoading = false;
                currentCapabilityReport = message.report || null;

                if (currentCapabilityReport && currentCapabilityReport.capabilities) {
                    const toolState = currentCapabilityReport.capabilities.tools;

                    if (!delegatedProvider) {
                        if (toolState === "supported") {
                            selectedModelSupportsTools = true;
                        } else if (toolState === "unsupported") {
                            selectedModelSupportsTools = false;
                        }
                    }
                }

                renderCapabilityBadges();
                renderAttachmentWarning();
                return;
            }

            if (message.type === "modelSelected") {
                modelSelect.value = message.model;

                const selectedDetails = availableModels.find(
                    model => model.name === message.model
                );

                selectedModelSupportsTools = selectedDetails?.supportsTools;
                modelSelect.disabled = false;

                capabilityRequestId += 1;
                currentCapabilityReport = null;
                capabilityLoading = true;
                renderCapabilityBadges();
                renderAttachmentWarning();

                requestModelCapabilities();

                const costTag =
                    selectedDetails?.cost === "free"
                        ? " (Free)"
                        : selectedDetails?.cost === "paid"
                            ? " (Paid)"
                            : "";

                setStatus(
                    modeSelect.value !== "agent"
                        ? modeSelect.value + " - " + message.model + costTag
                        : delegatedProvider || selectedModelSupportsTools === true
                            ? "Agent - " + message.model + costTag
                            : selectedModelSupportsTools === false
                                ? "Chat only - " + message.model + costTag
                                : "Agent (tool support unknown) - " + message.model + costTag
                );
                return;
            }

            if (message.type === "modelsError") {
                modelSelect.disabled = false;
                capabilityLoading = false;
                currentCapabilityReport = {
                    providerId: activeProviderId || providerSelect.value,
                    modelId: modelSelect.value,
                    capabilities: {
                        vision: "unknown",
                        tools: "unknown",
                        thinking: "unknown",
                        audio: "unknown",
                        text: "unknown"
                    },
                    source: "unavailable",
                    error: message.message || "Could not load models for this provider.",
                    fetchedAt: Date.now()
                };
                renderCapabilityBadges();
                renderAttachmentWarning();
                setStatus("Model error");
                addMessage("error", message.message);
                return;
            }

            if (message.type === "userMessage") {
                addMessage("user", message.content, {
                    messageId: message.messageId,
                    turnId: message.turnId,
                    timestamp: message.timestamp
                });
                setRunning(true);
                return;
            }

            if (message.type === "stream") {
                const element = ensureAssistantTurn(message);
                if (!element) {
                    return;
                }
                clearAssistantWaiting(element);

                // The model is producing output, so the "Thinking"
                // indicator is no longer needed.
                removeThinkingIndicator();

                const chunk =
                    typeof message.content === "string"
                        ? message.content
                        : "";

                appendStreamChunk(chunk);

                setStatus("Generating...");
                return;
            }

            if (message.type === "response") {
                // Streaming already rendered the assistant response. The
                // final message is the same stable assistant turn: replace
                // the last text part with the final answer, preserving any
                // earlier commentary and inline tool entries in order.
                let finalElement = streamingAssistantElement;
                if (
                    finalElement &&
                    message.messageId &&
                    finalElement.dataset.messageId !== message.messageId
                ) {
                    finalElement =
                        messageElementForId(message.messageId) || null;
                }
                if (!finalElement && message.messageId) {
                    finalElement = messageElementForId(message.messageId);
                }

                let createdFinal = false;
                if (!finalElement) {
                    finalElement = addMessage(
                        "assistant",
                        message.content || "",
                        {
                            messageId: message.messageId,
                            turnId: message.turnId,
                            timestamp: message.timestamp
                        }
                    );
                    createdFinal = true;
                }

                if (finalElement) {
                    clearAssistantWaiting(finalElement);
                    finalElement.classList.remove("streaming");
                    if (message.messageId) {
                        finalElement.dataset.messageId = message.messageId;
                    }
                    if (message.turnId) {
                        finalElement.dataset.turnId = message.turnId;
                    }
                    if (message.timestamp) {
                        finalElement.dataset.timestamp =
                            message.timestamp;
                    }

                    if (message.content && !createdFinal) {
                        const body = messageBody(finalElement);
                        if (body) {
                            if (streamingTextPart) {
                                renderStreamingTextPart(
                                    streamingTextPart
                                );
                            }
                            let targetText =
                                streamingTextPart &&
                                streamingTextPart.element &&
                                streamingTextPart.element.isConnected
                                    ? streamingTextPart.element
                                    : null;
                            if (!targetText) {
                                targetText =
                                    document.createElement("div");
                                targetText.className = "assistant-text";
                                body.appendChild(targetText);
                            }
                            targetText.hidden = false;
                            appendAssistantContent(
                                targetText,
                                message.content
                            );
                        }
                    }

                    if (message.content) {
                        addMessageActions(
                            finalElement,
                            message.content
                        );
                    }
                }

                // Keep the final snapshot for the compact background
                // command bar only; never render a task-card panel.
                if (message.activitySnapshot) {
                    latestLiveSnapshot = message.activitySnapshot;
                    renderBackgroundOpsBar(message.activitySnapshot);
                }

                streamingAssistantElement = null;
                streamingAssistantContent = "";
                streamingTextPart = null;
                inlineToolEntries = new Map();
                streamRenderQueued = false;
                pendingActivities = [];
                if (message.messageId) {
                    activeAssistantMessageId = message.messageId;
                }

                removeThinkingIndicator();
                autoScroll();

                const outcome = message.outcome || { kind: "completed", label: "Completed" };

                if (outcome.kind === "completed") {
                    setStatus(outcome.label || "Completed");
                } else {
                    // Incomplete, paused, blocked, budget and loop-protection
                    // outcomes must never be presented as a successful completion.
                    setStatus(outcome.label || "Not finished — progress saved for resume");
                }

                setRunning(false);
                return;
            }

            if (message.type === "plan") {
                addPlanCard(message.plan, message);
                return;
            }

            if (message.type === "error") {
                removeThinkingIndicator();

                const scopedId =
                    typeof message.messageId === "string" &&
                    message.messageId
                        ? message.messageId
                        : "";
                if (
                    scopedId &&
                    streamingAssistantElement &&
                    streamingAssistantElement.dataset.messageId !==
                        scopedId
                ) {
                    return;
                }

                let target = null;
                if (scopedId) {
                    target =
                        streamingAssistantElement &&
                        streamingAssistantElement.dataset.messageId ===
                            scopedId
                            ? streamingAssistantElement
                            : messageElementForId(scopedId);
                    if (!target) {
                        target = ensureAssistantTurn({
                            messageId: scopedId,
                            turnId: message.turnId,
                            timestamp: message.timestamp || Date.now()
                        });
                    }
                } else if (streamingAssistantElement) {
                    target = streamingAssistantElement;
                }

                if (target) {
                    clearAssistantWaiting(target);
                    target.classList.remove("streaming");
                    target.classList.add("has-error");
                    const body = messageBody(target);
                    if (body) {
                        let errorEl =
                            body.querySelector(".assistant-error");
                        if (!errorEl) {
                            errorEl = document.createElement("div");
                            errorEl.className = "assistant-error";
                            errorEl.setAttribute("role", "alert");
                            body.appendChild(errorEl);
                        }
                        errorEl.textContent =
                            message.message ||
                            "The request failed before the assistant could respond.";
                    }
                } else {
                    addMessage("error", message.message);
                }

                streamingAssistantElement = null;
                streamingAssistantContent = "";
                streamingTextPart = null;
                inlineToolEntries = new Map();
                streamRenderQueued = false;
                setStatus("Failed");
                setRunning(false);
                clearPendingActivities();
                autoScroll();
                return;
            }

            if (message.type === "status") {
                setStatus(message.status);

                /*
                 * Terminal statuses arrive already translated by
                 * the host (plain-language outcome labels). The
                 * webview only decides whether the run has ended;
                 * it never interprets internal stop-reason codes.
                 */
                if (isTerminalStatus(message.status)) {
                    if (streamingAssistantElement) {
                        clearAssistantWaiting(
                            streamingAssistantElement
                        );
                        streamingAssistantElement.classList.remove(
                            "streaming"
                        );
                    }
                    removeThinkingIndicator();
                    setRunning(false);
                }

                return;
            }

            if (message.type === "editProposal") {
                addProposal(message.proposal);
                setStatus("Edit proposal ready");
                return;
            }

            if (message.type === "editApplied") {
                removeProposalCard(message.proposalId);
                setStatus("Edit applied");
                return;
            }

            if (message.type === "editRejected") {
                removeProposalCard(message.proposalId);
                setStatus("Edit rejected");
            }
        });

        // Load registered providers, saved conversation, and workspace when the chat opens.

        vscode.postMessage({ type: "getProviders" });
        vscode.postMessage({ type: "getConversation" });
        vscode.postMessage({ type: "getWorkspace" });
        vscode.postMessage({ type: "getReaStatus" });
        vscode.postMessage({ type: "getPhpStatus" });
        vscode.postMessage({ type: "getPermissionState" });
        vscode.postMessage({ type: "getExecutionState" });
        vscode.postMessage({ type: "getLiveActivityState" });
        loadModels();

    </script>

</body>
</html>`;
}
