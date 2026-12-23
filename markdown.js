/*
 * Minimal, dependency-free Markdown for notes (works offline).
 * All text is HTML-escaped before formatting, and links are limited to
 * http(s)/mailto, so rendered notes can never inject markup or scripts.
 *
 * Supports: # headings, **bold**, *italic*, ~~strike~~, `code`, ``` fences,
 * - / * / 1. lists, - [ ] task lists, > quotes, --- rules, [links](url), bare URLs.
 */
(function () {
  const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const escapeHtml = (text) => text.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);

  const FENCE_RE = /^\s*```/;
  const HEADING_RE = /^(#{1,6})\s+(.*)$/;
  const RULE_RE = /^\s*([-*_])(\s*\1){2,}\s*$/;
  const QUOTE_RE = /^\s*>\s?(.*)$/;
  const LIST_RE = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  const TASK_RE = /^\[( |x|X)\]\s+(.*)$/;

  function safeHref(url) {
    if (/^(https?:\/\/|mailto:)/i.test(url)) return url;
    if (/^www\./i.test(url)) return `https://${url}`;
    return null;
  }

  function renderInline(text) {
    const codeSpans = [];
    let out = text.replace(/`([^`]+)`/g, (_, code) => {
      codeSpans.push(code);
      return `\u0000${codeSpans.length - 1}\u0000`;
    });

    out = escapeHtml(out);

    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
      const href = safeHref(url);
      return href ? `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>` : match;
    });
    out = out.replace(/(^|[\s(])((?:https?:\/\/|www\.)[^\s<]+[^\s<.,;:!?)])/g, (match, lead, url) => {
      const href = safeHref(url);
      return href ? `${lead}<a href="${href}" target="_blank" rel="noopener noreferrer">${url}</a>` : match;
    });

    out = out
      .replace(/\*\*(?=\S)(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/__(?=\S)(.+?)__/g, "<strong>$1</strong>")
      .replace(/~~(?=\S)(.+?)~~/g, "<del>$1</del>")
      .replace(/(^|[^*\w])\*(?=\S)([^*]+?)\*(?!\w)/g, "$1<em>$2</em>")
      .replace(/(^|[^_\w])_(?=\S)([^_]+?)_(?!\w)/g, "$1<em>$2</em>");

    return out.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${escapeHtml(codeSpans[Number(i)])}</code>`);
  }

  /** Render note text to safe HTML. Task checkboxes carry their source line index. */
  function render(source) {
    const lines = source.replace(/\r\n?/g, "\n").split("\n");
    const html = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      if (FENCE_RE.test(line)) {
        const code = [];
        i += 1;
        while (i < lines.length && !FENCE_RE.test(lines[i])) {
          code.push(lines[i]);
          i += 1;
        }
        i += 1;
        html.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
        continue;
      }

      if (!line.trim()) {
        i += 1;
        continue;
      }

      const heading = HEADING_RE.exec(line);
      if (heading) {
        const level = Math.min(heading[1].length, 3);
        html.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
        i += 1;
        continue;
      }

      if (RULE_RE.test(line)) {
        html.push("<hr>");
        i += 1;
        continue;
      }

      if (QUOTE_RE.test(line)) {
        const quoted = [];
        while (i < lines.length && QUOTE_RE.test(lines[i])) {
          quoted.push(renderInline(QUOTE_RE.exec(lines[i])[1]));
          i += 1;
        }
        html.push(`<blockquote>${quoted.join("<br>")}</blockquote>`);
        continue;
      }

      const listStart = LIST_RE.exec(line);
      if (listStart) {
        const ordered = /\d/.test(listStart[2]);
        const tag = ordered ? "ol" : "ul";
        const items = [];
        let hasTasks = false;
        while (i < lines.length) {
          const item = LIST_RE.exec(lines[i]);
          if (!item || /\d/.test(item[2]) !== ordered) break;
          const depth = Math.min(Math.floor(item[1].replace(/\t/g, "  ").length / 2), 4);
          const style = depth ? ` style="--depth:${depth}"` : "";
          const task = TASK_RE.exec(item[3]);
          if (task) {
            hasTasks = true;
            const checked = task[1].toLowerCase() === "x";
            items.push(
              `<li class="task-item${checked ? " done" : ""}"${style}><label><input type="checkbox" data-line="${i}"${checked ? " checked" : ""}><span>${renderInline(task[2])}</span></label></li>`
            );
          } else {
            items.push(`<li${style}>${renderInline(item[3])}</li>`);
          }
          i += 1;
        }
        html.push(`<${tag}${hasTasks ? ' class="task-list"' : ""}>${items.join("")}</${tag}>`);
        continue;
      }

      const paragraph = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !FENCE_RE.test(lines[i]) &&
        !HEADING_RE.test(lines[i]) &&
        !QUOTE_RE.test(lines[i]) &&
        !LIST_RE.test(lines[i]) &&
        !RULE_RE.test(lines[i])
      ) {
        paragraph.push(renderInline(lines[i]));
        i += 1;
      }
      html.push(`<p>${paragraph.join("<br>")}</p>`);
    }

    return html.join("");
  }

  /** Strip Markdown syntax from one line, for titles and list previews. */
  function toPlainText(line) {
    return line
      .replace(/^\s*(#{1,6}\s+|>\s?|[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)/, "")
      .replace(/^\s*```.*$/, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/(\*\*|__|~~|`)/g, "")
      .replace(/(^|\W)[*_](\S.*?\S|\S)[*_](?=\W|$)/g, "$1$2")
      .trim();
  }

  /** Flip the "[ ]" / "[x]" marker on a given source line. */
  function toggleTask(source, lineIndex) {
    const lines = source.split("\n");
    const line = lines[lineIndex];
    if (line === undefined) return source;
    lines[lineIndex] = line.replace(/^(\s*(?:[-*+]|\d+[.)])\s+)\[( |x|X)\]/, (_, lead, mark) =>
      `${lead}[${mark === " " ? "x" : " "}]`
    );
    return lines.join("\n");
  }

  /**
   * For Enter inside a list item: the text to insert to continue the list,
   * or `{ endList: true }` when the item is empty (Enter twice exits a list).
   */
  function continueList(currentLine) {
    const item = LIST_RE.exec(currentLine);
    if (!item) return null;
    const [, indent, marker, rest] = item;
    const task = TASK_RE.exec(rest);
    const content = task ? task[2] : rest;
    if (!content.trim()) return { endList: true };
    const nextMarker = /\d/.test(marker) ? `${parseInt(marker, 10) + 1}${marker.slice(-1)}` : marker;
    return { insert: `\n${indent}${nextMarker} ${task ? "[ ] " : ""}` };
  }

  window.HexClockMarkdown = { render, toPlainText, toggleTask, continueList };
})();
