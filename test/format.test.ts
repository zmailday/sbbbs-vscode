import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LoadedTopicState,
  buildTopicDocument,
  formatFloorReplyPrefix,
} from '../src/core/format';
import { TopicDetailResponse } from '../src/core/types';

test('formatFloorReplyPrefix uses exact sb.sb space-separated @name #floor format', () => {
  assert.equal(
    formatFloorReplyPrefix({ uid: 100, username: 'alice' }, 5),
    '@alice #5 '
  );
  assert.equal(formatFloorReplyPrefix(null, 8), '@火星人 #8 ');
});

test('buildTopicDocument maps topic, floor headers, sub-replies, and expansion anchors accurately', () => {
  const detail: TopicDetailResponse = {
    id: 1024,
    title: '测试贴子标题',
    url: '/t/1024/',
    forum: { id: 1, slug: 'tech', name: '技术' },
    author: { uid: 6666, username: 'op_user', level: 5 },
    created_at: '2026-12-30T10:00:00Z',
    last_reply_at: '2026-12-30T11:00:00Z',
    last_reply_user: { uid: 7777, username: 'bob' },
    reply_count: 4,
    view_count: 100,
    like_count: 2,
    dislike_count: 0,
    pinned: false,
    pinned_here: false,
    featured: true,
    closed: false,
    kind: '',
    special_ended: false,
    layout: 'tree',
    body_html: '<p>主贴正文内容</p><p><img src="https://sb.sb.sb/attachments/a/pic.webp" alt="示例图"></p>',
    locked: false,
    can_reply: true,
    reply_order_desc: false,
    edited_at: null,
    floor_count: 2,
    next: 'cursor_next_page',
    prev: '',
    floors: [
      {
        id: 11,
        no: 1,
        parent_no: 0,
        root_no: 0,
        author: { uid: 7777, username: 'bob', level: 3 },
        body_html: '<p>一楼回复</p>',
        created_at: '2026-12-30T10:10:00Z',
        is_op: false,
        box: {
          replies: [
            {
              id: 12,
              no: 2,
              parent_no: 1,
              root_no: 1,
              author: { uid: 6666, username: 'op_user' },
              to: { uid: 7777, username: 'bob' },
              body_html: '<p>楼中楼回复</p>',
              created_at: '2026-12-30T10:20:00Z',
              is_op: true,
            },
          ],
          total: 5,
          next: 'box_cursor_2',
          prev: '',
        },
      },
      {
        id: 13,
        no: 3,
        parent_no: 0,
        root_no: 0,
        author: null,
        deleted: true,
        deleted_by: 'author',
      },
    ],
  };

  const state: LoadedTopicState = {
    detail,
    items: detail.floors!,
    nextCursor: detail.next,
    prevCursor: '',
    layout: 'tree',
  };

  const model = buildTopicDocument(state, 'https://sb.sb');
  assert.equal(model.topicHeaderLine, 0);
  assert.ok(model.topicFooterLine > model.topicReplyAnchorLine);
  assert.ok(model.markdown.startsWith('\n\n# [精华] 测试贴子标题'));
  assert.equal(model.images.length, 1);
  assert.equal(model.images[0].url, 'https://sb.sb.sb/attachments/a/pic.webp');
  assert.match(model.markdown, /# \[精华\] 测试贴子标题/);
  assert.match(model.markdown, /### #1 \*\*bob\*\*/);
  assert.match(model.markdown, /> \*\*#2\*\* \*\*op_user\*\* \[楼主\] 回复 \*\*bob\*\*/);
  assert.match(model.markdown, /### #3 \*\(该楼层已由作者删除\)\*/);
  assert.ok(model.loadMoreFloorsLine !== null);

  // Verify Comment API line targets
  assert.deepEqual(model.lineToTarget.get(model.topicReplyAnchorLine), {
    kind: 'topic',
  });

  const floor1 = model.anchors.find((a) => a.floorNo === 1)!;
  assert.ok(floor1);
  assert.equal(floor1.hasMoreBox, true);
  assert.equal(floor1.boxLoadedCount, 1);
  assert.equal(floor1.boxTotalCount, 5);
  assert.deepEqual(model.lineToTarget.get(floor1.headerLine), {
    kind: 'reply',
    floorNo: 1,
    authorName: 'bob',
    replyId: 11,
  });

  const subReply = model.anchors.find((a) => a.floorNo === 2)!;
  assert.ok(subReply);
  assert.equal(subReply.isSubReply, true);
  assert.deepEqual(model.lineToTarget.get(subReply.headerLine), {
    kind: 'reply',
    floorNo: 2,
    authorName: 'op_user',
    replyId: 12,
  });

  // Deleted floor must not be commentable
  const deletedFloor = model.anchors.find((a) => a.floorNo === 3)!;
  assert.equal(deletedFloor.isDeleted, true);
  assert.equal(model.lineToTarget.has(deletedFloor.headerLine), false);
});
