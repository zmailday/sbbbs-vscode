import { htmlToReaderMarkdown } from './htmlToMarkdown';
import {
  ReplyItem,
  TopicDetailResponse,
  TopicSummary,
  UserSummary,
} from './types';

export function formatAuthorName(author: UserSummary | null | undefined): string {
  return author?.username || '火星人';
}

export function formatFloorReplyPrefix(
  author: UserSummary | null | undefined,
  floorNo: number
): string {
  // Exact sb.sb rule (§四 POST /api/v1/topics/{id}/replies/):
  // "@name #floor " with at least one ASCII space between @name and #floor.
  return `@${formatAuthorName(author)} #${floorNo} `;
}

export function formatLocalDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return '';
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso;
  }
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function formatRelativeTime(
  iso: string | null | undefined,
  nowMs = Date.now()
): string {
  if (!iso) {
    return '';
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return iso;
  }
  const diffSec = Math.floor((nowMs - d.getTime()) / 1000);
  if (diffSec < 60) {
    return '刚刚';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin}分钟前`;
  }
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) {
    return `${diffHour}小时前`;
  }
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) {
    return `${diffDay}天前`;
  }
  return formatLocalDateTime(iso);
}

export function formatTopicBadges(topic: TopicSummary): string[] {
  const badges: string[] = [];
  if (topic.pinned_here || topic.pinned) {
    badges.push('置顶');
  }
  if (topic.featured) {
    badges.push('精华');
  }
  if (topic.closed) {
    badges.push('已关闭');
  }
  if (topic.kind) {
    const kindMap: Record<string, string> = {
      poll: '投票',
      bounty: '悬赏',
      prize: '抽奖',
      redpacket: '红包',
    };
    badges.push(kindMap[topic.kind] ?? topic.kind);
  }
  if (topic.replied) {
    badges.push('已回');
  }
  if (topic.market?.tags?.length) {
    for (const t of topic.market.tags) {
      if (t.label) {
        badges.push(t.label);
      }
    }
  }
  return badges;
}

export interface FloorAnchor {
  replyId: number;
  floorNo: number;
  rootNo: number;
  authorName: string;
  headerLine: number;
  startLine: number;
  endLine: number;
  isSubReply: boolean;
  isDeleted: boolean;
  boxExpandLine?: number;
  boxLoadedCount?: number;
  boxTotalCount?: number;
  hasMoreBox?: boolean;
}

export interface LoadedTopicState {
  detail: TopicDetailResponse;
  /** Accumulated top-level floors (tree) or replies (flat) across pages. */
  items: ReplyItem[];
  /** Extra loaded box replies by root floor no, merged into items[i].box. */
  nextCursor: string;
  prevCursor: string;
  layout: 'tree' | 'flat';
}

export type ReplyTarget =
  | { kind: 'topic' }
  | { kind: 'reply'; floorNo: number; authorName: string; replyId: number };

export interface ImageAnchor {
  line: number;
  label: string;
  url: string;
  labelStart: number;
  labelEnd: number;
}

export interface TopicDocumentModel {
  markdown: string;
  topicHeaderLine: number;
  topicFooterLine: number;
  topicReplyAnchorLine: number;
  loadMoreFloorsLine: number | null;
  anchors: FloorAnchor[];
  images: ImageAnchor[];
  commentableLines: number[];
  lineToTarget: Map<number, ReplyTarget>;
}

function renderAuthorMeta(author: UserSummary | null | undefined, isOp?: boolean): string {
  const name = formatAuthorName(author);
  const tags: string[] = [];
  if (author?.uid) {
    tags.push(`#${author.uid}`);
  }
  if (typeof author?.level === 'number') {
    tags.push(`Lv.${author.level}`);
  }
  if (isOp) {
    tags.push('楼主');
  }
  if (author?.is_staff) {
    tags.push('管理');
  }
  return tags.length > 0 ? `**${name}** (${tags.join(' · ')})` : `**${name}**`;
}

function renderDeletedText(deletedBy?: string): string {
  if (deletedBy === 'author') {
    return '*(该楼层已由作者删除)*';
  }
  if (deletedBy === 'staff') {
    return '*(该楼层已由版主删除)*';
  }
  return '*(该楼层已删除)*';
}

/**
 * Renders a loaded topic + its accumulated floors/replies into a clean,
 * distraction-free Markdown document and builds a line-level anchor map
 * for VS Code's Comment API and CodeLens.
 */
export function buildTopicDocument(
  state: LoadedTopicState,
  baseUrl = 'https://sb.sb'
): TopicDocumentModel {
  const lines: string[] = [];
  const anchors: FloorAnchor[] = [];
  const lineToTarget = new Map<number, ReplyTarget>();
  const commentableLines = new Set<number>();

  const pushLines = (text: string): number => {
    const start = lines.length;
    for (const l of text.split('\n')) {
      lines.push(l);
    }
    return start;
  };

  const { detail } = state;
  const badges = formatTopicBadges(detail);
  const badgePrefix = badges.length > 0 ? `[${badges.join('][')}] ` : '';

  // Leave breathing room between top CodeLens action bar (line 0) and the title heading
  const topicHeaderLine = pushLines('');
  pushLines('');
  pushLines(`# ${badgePrefix}${detail.title}`);
  const metaParts = [
    `版块: ${detail.forum?.name || ''}`,
    `作者: ${renderAuthorMeta(detail.author, true)}`,
    `发布: ${formatLocalDateTime(detail.created_at)}`,
    `回复: ${detail.reply_count}`,
    `浏览: ${detail.view_count}`,
  ];
  if (detail.edited_at) {
    metaParts.push(`编辑: ${formatLocalDateTime(detail.edited_at)}`);
  }
  if (detail.device) {
    metaParts.push(`来自 ${detail.device}`);
  }
  pushLines('');
  pushLines(`> ${metaParts.join(' | ')}`);

  if (detail.kind) {
    pushLines(
      `> *提示：这是一个特殊类型贴子（${detail.kind}），完整交互可使用右上角「在浏览器中打开原贴」。*`
    );
  }
  if (detail.closed) {
    pushLines('> *该主题已关闭，无法继续回复。*');
  } else if (detail.poster_sanctioned) {
    pushLines('> *楼主当前处于受限状态，无法回复此贴。*');
  }

  pushLines('');
  if (detail.locked) {
    pushLines('*(该主题对访客不可见，请先执行 OIDC 登录查看正文与回复。)*');
  } else {
    const bodyMd = htmlToReaderMarkdown(detail.body_html, baseUrl);
    pushLines(bodyMd || '*(无正文内容)*');
  }

  pushLines('');
  const topicReplyAnchorLine = pushLines(
    detail.can_reply
      ? '---'
      : '---'
  );
  if (detail.can_reply) {
    commentableLines.add(topicReplyAnchorLine);
    lineToTarget.set(topicReplyAnchorLine, { kind: 'topic' });
  }

  // Highlighted top lit replies summary (if present and on first view)
  if (detail.pinned_replies && detail.pinned_replies.length > 0) {
    pushLines('');
    pushLines(`### 置顶回贴 (${detail.pinned_replies.length})`);
    for (const r of detail.pinned_replies) {
      const snippet = htmlToReaderMarkdown(r.body_html || '', baseUrl)
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n');
      pushLines(`> **#${r.no}** ${formatAuthorName(r.author)} · ${formatRelativeTime(r.created_at)}`);
      pushLines(snippet);
      pushLines('');
    }
  }

  pushLines('');
  const layoutLabel = state.layout === 'tree' ? '楼中楼' : '平铺';
  pushLines(
    `## 回复列表（共 ${detail.reply_count} 条 · ${layoutLabel} · 点击楼层行号旁 + 可直接回复该楼）`
  );
  if (detail.can_reply) {
    const sectionHeaderLine = lines.length - 1;
    commentableLines.add(sectionHeaderLine);
    lineToTarget.set(sectionHeaderLine, { kind: 'topic' });
  }

  if (state.items.length === 0) {
    pushLines('');
    pushLines('*(暂无回复)*');
  } else {
    for (const item of state.items) {
      pushLines('');
      const startLine = lines.length;
      const authorName = formatAuthorName(item.author);

      if (item.deleted) {
        const headerLine = pushLines(`### #${item.no} ${renderDeletedText(item.deleted_by)}`);
        anchors.push({
          replyId: item.id,
          floorNo: item.no,
          rootNo: item.root_no || item.no,
          authorName,
          headerLine,
          startLine,
          endLine: headerLine,
          isSubReply: false,
          isDeleted: true,
        });
      } else {
        const timeStr = formatRelativeTime(item.created_at);
        const deviceStr = item.device ? ` · 来自 ${item.device}` : '';
        const parentHint =
          state.layout === 'flat' && item.parent_no > 0
            ? ` 回复 #${item.parent_no}`
            : '';
        const headerLine = pushLines(
          `### #${item.no} ${renderAuthorMeta(item.author, item.is_op)}${parentHint} · ${timeStr}${deviceStr}`
        );
        pushLines('');
        const replyMd = htmlToReaderMarkdown(item.body_html || '', baseUrl);
        pushLines(replyMd || '*(无内容)*');
        const endLine = lines.length - 1;

        const target: ReplyTarget = {
          kind: 'reply',
          floorNo: item.no,
          authorName,
          replyId: item.id,
        };
        if (detail.can_reply) {
          commentableLines.add(headerLine);
          lineToTarget.set(headerLine, target);
          if (endLine !== headerLine) {
            commentableLines.add(endLine);
            lineToTarget.set(endLine, target);
          }
        }

        const anchor: FloorAnchor = {
          replyId: item.id,
          floorNo: item.no,
          rootNo: item.no,
          authorName,
          headerLine,
          startLine,
          endLine,
          isSubReply: false,
          isDeleted: false,
        };

        // Tree mode sub-replies box
        if (state.layout === 'tree' && item.box && item.box.replies.length > 0) {
          pushLines('');
          for (const sub of item.box.replies) {
            const subStart = lines.length;
            const subAuthor = formatAuthorName(sub.author);
            if (sub.deleted) {
              const subLine = pushLines(
                `> **#${sub.no}** ${renderDeletedText(sub.deleted_by)}`
              );
              anchors.push({
                replyId: sub.id,
                floorNo: sub.no,
                rootNo: item.no,
                authorName: subAuthor,
                headerLine: subLine,
                startLine: subStart,
                endLine: subLine,
                isSubReply: true,
                isDeleted: true,
              });
              continue;
            }

            const toPart = sub.to ? ` 回复 **${formatAuthorName(sub.to)}**` : '';
            const opTag = sub.is_op ? ' [楼主]' : '';
            const subText = htmlToReaderMarkdown(sub.body_html || '', baseUrl)
              .replace(/\n+/g, ' ')
              .trim();
            const subLine = pushLines(
              `> **#${sub.no}** **${subAuthor}**${opTag}${toPart} (${formatRelativeTime(
                sub.created_at
              )}): ${subText}`
            );

            if (detail.can_reply) {
              commentableLines.add(subLine);
              lineToTarget.set(subLine, {
                kind: 'reply',
                floorNo: sub.no,
                authorName: subAuthor,
                replyId: sub.id,
              });
            }

            anchors.push({
              replyId: sub.id,
              floorNo: sub.no,
              rootNo: item.no,
              authorName: subAuthor,
              headerLine: subLine,
              startLine: subStart,
              endLine: subLine,
              isSubReply: true,
              isDeleted: false,
            });
          }

          if (item.box.next) {
            const expandLine = pushLines(
              `> *…… 该楼还有更多楼中楼回复（当前已加载 ${item.box.replies.length}/${item.box.total} 条），点击上方 CodeLens 展开 ……*`
            );
            anchor.boxExpandLine = expandLine;
            anchor.boxLoadedCount = item.box.replies.length;
            anchor.boxTotalCount = item.box.total;
            anchor.hasMoreBox = true;
          }
        } else if (state.layout === 'tree' && item.box && item.box.total > 0 && item.box.next) {
          const expandLine = pushLines(
            `> *…… 该楼共有 ${item.box.total} 条楼中楼回复，点击上方 CodeLens 展开 ……*`
          );
          anchor.boxExpandLine = expandLine;
          anchor.boxLoadedCount = item.box.replies.length;
          anchor.boxTotalCount = item.box.total;
          anchor.hasMoreBox = true;
        }

        anchors.push(anchor);
      }

      pushLines('');
      pushLines('---');
    }
  }

  let loadMoreFloorsLine: number | null = null;
  if (state.nextCursor) {
    pushLines('');
    pushLines('');
    loadMoreFloorsLine = pushLines(
      `> 还有更多楼层未加载（已加载 ${state.items.length}/${detail.floor_count}），可点击此处 CodeLens 或执行「烧饼论坛: 加载更多楼层」。`
    );
  }

  // Bottom action bar anchor (mirrors top CodeLens bar with breathing room)
  pushLines('');
  const topicFooterLine = pushLines('');

  // Extract inline `[查看图片...](url)` links so VS Code can offer 1-click in-editor image preview
  const images: ImageAnchor[] = [];
  const imageLinkRe = /\[(查看图片(?::[^\]]*)?)\]\((https?:\/\/[^)\s]+)\)/g;
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const lineText = lines[lineIdx];
    imageLinkRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = imageLinkRe.exec(lineText)) !== null) {
      images.push({
        line: lineIdx,
        label: m[1],
        url: m[2],
        labelStart: m.index,
        labelEnd: m.index + m[1].length + 2, // covers `[查看图片...]`
      });
    }
  }

  return {
    markdown: lines.join('\n'),
    topicHeaderLine,
    topicFooterLine,
    topicReplyAnchorLine,
    loadMoreFloorsLine,
    anchors,
    images,
    commentableLines: Array.from(commentableLines).sort((a, b) => a - b),
    lineToTarget,
  };
}
