import { useEffect, useState } from 'react';
import { buildNotionEmbedUrl } from '@flowcyto/cyto-core';
import { useStudio } from '../store/workspaceStore';
import { labMode } from '../store/windowManager';
import { run, useResult } from '../store/compute';
import { Icon, Modal, save } from './UI';

function extractNotionId(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const uuid = trimmed.match(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/);
  if (uuid) return uuid[0].toLowerCase();
  // Match trailing or path-embedded 32-hex Notion ID (ignoring query ?v=... view IDs)
  const withoutQuery = trimmed.split(/[?#]/)[0];
  const hex32 = withoutQuery.match(/([0-9a-fA-F]{32})$/) ?? trimmed.match(/\b([0-9a-fA-F]{32})\b/);
  return hex32 ? hex32[1].toLowerCase() : undefined;
}

function shellSingleQuote(value: string): string {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

export function NotionModal({ close }: { close: () => void }) {
  const s = useStudio();
  const [targetType, setTargetType] = useState<'parentPageId' | 'databaseId' | 'appendToPageId'>('parentPageId');
  const [targetId, setTargetId] = useState('');
  const [title, setTitle] = useState(() => `${s.study.workspace.name || s.sample.name} · FlowCyto Report`);
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [includeComparison, setIncludeComparison] = useState(true);
  const [notes, setNotes] = useState('');
  const [debouncedTitle, setDebouncedTitle] = useState(title);
  const [debouncedNotes, setDebouncedNotes] = useState(notes);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedTitle(title);
      setDebouncedNotes(notes);
    }, 300);
    return () => clearTimeout(t);
  }, [title, notes]);

  const isLocal = s.study.fixture === 'local';
  const hasCustomDemoEdits =
    !isLocal && (s.dirty || s.gates.some((g) => /^(gate_|boolean_|Cluster_)/.test(g.id)));

  const isPublicWebOrigin =
    typeof window !== 'undefined' &&
    /^https?:\/\//i.test(window.location.origin) &&
    !/^(localhost|127\.0\.0\.1|\[::1\]|tauri\.localhost)$/i.test(window.location.hostname);
  const origin = isPublicWebOrigin
    ? window.location.origin + window.location.pathname
    : 'https://science64.github.io/FlowCyto/';

  const embedDisabled = labMode || isLocal || hasCustomDemoEdits;
  const embedUrl = embedDisabled
    ? undefined
    : buildNotionEmbedUrl(origin, {
        fixture: s.study.fixture,
        sample: s.index,
        gate: s.gateId !== 'root' ? s.gateId : undefined,
        x: s.view.x,
        y: s.view.y,
        theme: s.light ? 'light' : 'dark',
        exclude: s.exclude,
      });

  const cleanTarget = extractNotionId(targetId);
  const invalidTarget = targetId.trim().length > 0 && !cleanTarget;
  const report = useResult(
    () =>
      run('notionReport', s.study, s.index, {
        title: debouncedTitle,
        embedUrl,
        parentPageId: targetType === 'parentPageId' ? cleanTarget : undefined,
        databaseId: targetType === 'databaseId' ? cleanTarget : undefined,
        appendToPageId: targetType === 'appendToPageId' ? cleanTarget : undefined,
        includeDiagnostics,
        includeComparison,
        exclude: s.exclude,
        notes: debouncedNotes.trim() || undefined,
      }),
    [
      s.study,
      s.index,
      s.exclude,
      debouncedTitle,
      embedUrl,
      targetType,
      cleanTarget,
      includeDiagnostics,
      includeComparison,
      debouncedNotes,
    ],
  );

  const cliFlag =
    targetType === 'databaseId'
      ? '--database'
      : targetType === 'appendToPageId'
        ? '--append-page'
        : '--parent-page';
  const cliCmd = `flowcyto notion publish *.fcs ${cliFlag} ${shellSingleQuote(cleanTarget ?? '<notion-id>')} --title ${shellSingleQuote(title)} --plots`;

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      s.notify(label);
    } catch {
      s.notify('Clipboard unavailable in this browser context', 'warn');
    }
  }

  return (
    <Modal id="notion-modal" title={labMode ? 'Export local report' : 'Notion ELN Report & Embed'} close={close}>
      <p>
        {labMode ? 'Download your report as Markdown or JSON. Keep the saved files private.' : 'Export Notion Markdown or REST API JSON blocks for your Electronic Lab Notebook.'}
        {!labMode && ' Unedited demo datasets also support live embeds.'}{' '}
        <span className="smallText">
          ({s.exclude ? 'QC-filtered events' : 'All events'})
        </span>
      </p>
      {!labMode && isLocal && (
        <div className="warnBanner" role="note" data-testid="notion-local-warning">
          <strong>Local files stay on your computer:</strong> live <code>?embed=notion</code> URLs only render
          built-in demo datasets. Use <strong>Copy for Notion</strong>, <strong>Download .notion.json</strong>,
          or the CLI publish command below with <code>--plots</code> to attach static figures of your data.
        </div>
      )}
      {!labMode && hasCustomDemoEdits && (
        <div className="infoBanner" role="note" data-testid="notion-custom-warning">
          <strong>Live embed disabled for edited/promoted gates:</strong> a <code>?embed=notion</code> URL only
          loads unmodified built-in demo gates and cannot reproduce your custom edits or promoted clusters. Use{' '}
          <strong>Copy for Notion</strong>, <strong>Download .notion.json</strong>, or export a static figure from
          Figure Layout instead.
        </div>
      )}
      <div className="notionGrid">
        <label>
          Report title
          <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Report title" />
        </label>
        {!labMode && (
          <>
            <label>
              Target
              <select
                aria-label="Notion target type"
                value={targetType}
                onChange={(e) => setTargetType(e.target.value as 'parentPageId' | 'databaseId' | 'appendToPageId')}
              >
                <option value="parentPageId">Parent Page</option>
                <option value="databaseId">Database Row</option>
                <option value="appendToPageId">Append to Page</option>
              </select>
            </label>
            <label>
              Notion Page / DB ID or URL
              <input
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                placeholder="Paste Notion URL or 32-char ID (optional)"
                aria-label="Notion ID"
              />
            </label>
          </>
        )}
        <label>
          Experiment notes
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional summary or gating rationale…"
            aria-label="Experiment notes"
          />
        </label>
      </div>
      {invalidTarget && (
        <p className="warn smallText" role="alert">
          Could not find a 32-character Notion page/database ID in that input. Paste a Notion page URL or 32-hex ID.
        </p>
      )}
      <div className="row wrap">
        <label>
          <input
            type="checkbox"
            checked={includeDiagnostics}
            onChange={(e) => setIncludeDiagnostics(e.target.checked)}
          />
          Include panel diagnostics
        </label>
        <label>
          <input
            type="checkbox"
            checked={includeComparison}
            onChange={(e) => setIncludeComparison(e.target.checked)}
          />
          Include cohort comparison
        </label>
      </div>
      {report.value && <pre className="notionPreview">{report.value.markdown}</pre>}
      {report.error && <p className="warn">{report.error}</p>}
      <div className="row wrap">
        <button
          type="button"
          className="primary"
          data-testid="notion-copy-md"
          disabled={!report.value}
          onClick={() => report.value && void copyText(report.value.markdown, 'Copied Notion Markdown')}
        >
          <Icon name="check" size={14} />
          {labMode ? 'Copy Markdown' : 'Copy for Notion'}
        </button>
        <button
          type="button"
          data-testid="notion-download-md"
          disabled={!report.value}
          onClick={() => report.value && void save('flowcyto-notion-report.md', report.value.markdown, 'text/markdown')}
        >
          Download .md
        </button>
        <button
          type="button"
          data-testid="notion-download-json"
          disabled={!report.value}
          onClick={() => {
            if (!report.value) return;
            const jsonPayload = report.value.pagePayload
              ? report.value.remainingChunks?.length
                ? { ...report.value.pagePayload, remainingChunks: report.value.remainingChunks }
                : report.value.pagePayload
              : { title: report.value.title, blocks: report.value.blocks };
            void save('flowcyto-notion-blocks.json', JSON.stringify(jsonPayload, null, 2), 'application/json');
          }}
        >
          Download .notion.json
        </button>
        {!labMode && (
          <button
            type="button"
            data-testid="notion-copy-embed"
            disabled={embedDisabled || !embedUrl || Boolean(report.error)}
            title={
              isLocal
                ? 'Disabled for local FCS files — live embeds only support built-in demo datasets'
                : hasCustomDemoEdits
                  ? 'Disabled because custom or promoted gates cannot be reproduced in a stateless demo embed URL'
                  : 'Copy interactive ?embed=notion URL (demo dataset)'
            }
            onClick={() => embedUrl && void copyText(embedUrl, 'Copied Notion embed URL')}
          >
            {isLocal ? 'Embed URL (Demo Only)' : hasCustomDemoEdits ? 'Embed URL (Unmodified Demo Only)' : 'Copy Embed URL'}
          </button>
        )}
      </div>
      {!labMode && (
        <div className="notionCliBox">
          <div className="row spread">
            <span className="smallText">Direct CLI / Agent Publish Command (uses exported NOTION_TOKEN)</span>
            <button
              type="button"
              className="flat"
              onClick={() => void copyText(cliCmd, 'Copied CLI publish command')}
            >
              Copy command
            </button>
          </div>
          <code>{cliCmd}</code>
        </div>
      )}
    </Modal>
  );
}
