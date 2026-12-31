export interface UrlScheme {
  topic_prefix: string;
  forum_prefix: string;
  user_prefix: string;
  seo_slugs: boolean;
}

export interface ForumInfo {
  id: number;
  slug: string;
  name: string;
  description: string;
  url: string;
  can_post: boolean;
  can_reply: boolean;
  post_interval_seconds: number;
  market_kind?: 'trade' | 'cosub' | string;
}

export interface SiteLimits {
  topic_max_chars: number;
  reply_max_chars: number;
  topic_title_max_runes: number;
  post_interval_seconds: number;
  topics_per_page: number;
  replies_per_page: number;
  search_min_chars?: number;
}

export interface SiteFeatures {
  points?: boolean;
  lights?: boolean;
  oidc?: boolean;
  uploads?: boolean;
  tips?: boolean;
  [key: string]: boolean | undefined;
}

export interface NotificationKindInfo {
  kind: string;
  label: string;
}

export interface SiteInfo {
  name: string;
  base_url: string;
  version?: string;
  min_app_version?: string;
  url_scheme: UrlScheme;
  forums: ForumInfo[];
  limits: SiteLimits;
  features?: SiteFeatures;
  notification_kinds?: NotificationKindInfo[];
  docs?: Record<string, string>;
  pages?: Record<string, string>;
  oidc?: {
    issuer: string;
    discovery: string;
  };
}

export interface UserGroupInfo {
  name: string;
  kind?: string;
  short?: string;
  color?: string;
  ink?: string;
}

export interface UserSummary {
  uid: number;
  username: string;
  avatar?: string;
  url?: string;
  level?: number;
  level_name?: string;
  uid_vanity?: boolean;
  is_staff?: boolean;
  group?: UserGroupInfo;
  signature_html?: string;
}

export interface MePersonalPrefs {
  post_classic?: boolean;
  tree_view?: boolean;
  home_sort_created?: boolean;
  link_last_reply?: boolean;
}

export interface MeInfo extends UserSummary {
  email_verified: boolean;
  can_speak: boolean;
  can_manage: boolean;
  in_debt: boolean;
  unread_notifications: number;
  topic_count: number;
  reply_count: number;
  points?: number;
  growth?: number;
  personal?: MePersonalPrefs;
}

export interface TopicForumRef {
  id: number;
  slug: string;
  name: string;
}

export interface TopicMarketTag {
  label: string;
  tone?: string;
}

export interface TopicMarketMeta {
  id?: number;
  intent?: string;
  status?: string;
  legacy?: boolean;
  tags?: TopicMarketTag[];
}

export interface TopicSummary {
  id: number;
  title: string;
  url: string;
  forum: TopicForumRef;
  author: UserSummary | null;
  created_at: string;
  last_reply_at: string;
  last_reply_user: UserSummary | null;
  reply_count: number;
  view_count: number;
  like_count: number;
  dislike_count: number;
  pinned: boolean;
  pinned_here: boolean;
  featured: boolean;
  closed: boolean;
  kind: string;
  special_ended: boolean;
  highlight_color?: string;
  replied?: boolean;
  joined?: boolean;
  market?: TopicMarketMeta;
}

export type TopicSort = 'comment' | 'post';
export type TopicKindFilter =
  | ''
  | 'hot'
  | 'pinned'
  | 'featured'
  | 'poll'
  | 'bounty'
  | 'prize'
  | 'redpacket';

export interface TopicListResponse {
  topics: TopicSummary[];
  sort: TopicSort;
  total: number;
  next: string;
  forum?: ForumInfo;
}

export interface ReplyBox {
  replies: ReplyItem[];
  total: number;
  next: string;
  prev: string;
  url?: string;
}

export interface ReplyItem {
  id: number;
  no: number;
  parent_no: number;
  root_no: number;
  author: UserSummary | null;
  to?: UserSummary | null;
  body_html?: string;
  body?: string;
  created_at?: string;
  edited_at?: string | null;
  light_count?: number;
  is_op?: boolean;
  url?: string;
  deleted?: boolean;
  deleted_by?: 'author' | 'staff' | 'system' | string;
  muted?: boolean;
  device?: string;
  device_platform?: string;
  box?: ReplyBox;
}

export interface TopicDetailResponse extends TopicSummary {
  layout: 'tree' | 'flat';
  body_html: string;
  body?: string;
  locked: boolean;
  can_reply: boolean;
  reply_order_desc: boolean;
  edited_at: string | null;
  muted?: boolean;
  poster_sanctioned?: boolean;
  device?: string;
  device_platform?: string;
  floors?: ReplyItem[];
  replies?: ReplyItem[];
  pinned_replies?: ReplyItem[];
  top_lit?: ReplyItem[];
  floor_count: number;
  next: string;
  prev: string;
  focus?: {
    no: number;
    root: number;
  };
}

export interface FloorRepliesResponse {
  root: number;
  replies: ReplyItem[];
  total: number;
  next: string;
  prev: string;
}

export interface CreateTopicResponse {
  id: number;
  url?: string;
  held: boolean;
  review?: boolean;
  review_url?: string;
  message: string;
}

export interface CreateReplyResponse {
  id: number;
  no: number;
  parent_no: number;
  root_no: number;
  topic_id: number;
  url?: string;
  held: boolean;
  review?: boolean;
  review_url?: string;
  message: string;
  reply?: ReplyItem;
}

export interface PostingNoticeItem {
  heading: string;
  text: string;
}

export interface PostingNoticeContent {
  title: string;
  items: PostingNoticeItem[];
  rules?: {
    text: string;
    link_text: string;
    url: string;
  };
  button: string;
  note: string;
  seconds: number;
  remaining: number | null;
}

export interface PostingNoticeResponse {
  required: boolean;
  notice?: PostingNoticeContent;
}

export interface PostingNoticeStartResponse {
  required: boolean;
  remaining?: number;
}

export interface PostingNoticeAckResponse {
  required: boolean;
  message?: string;
}

export interface NotificationTopicRef {
  id: number;
  title: string;
  url: string;
  reply_id: number | null;
  reply_no: number | null;
}

export interface NotificationItem {
  id: number;
  kind: string;
  kind_label: string;
  content: string;
  content_html: string;
  sender: UserSummary | null;
  read: boolean;
  created_at: string;
  topic?: NotificationTopicRef | null;
}

export interface NotificationListResponse {
  notifications: NotificationItem[];
  unread: number;
  unread_by_kind?: Record<string, number>;
  total: number;
  next: string;
}

export interface NotificationsReadResponse {
  unread: number;
}

export interface OidcDiscoveryDocument {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint?: string;
  revocation_endpoint?: string;
  end_session_endpoint?: string;
  jwks_uri?: string;
  scopes_supported?: string[];
  code_challenge_methods_supported?: string[];
}

export interface OidcTokenResponse {
  access_token: string;
  token_type: string;
  expires_in?: number;
  refresh_token?: string;
  id_token?: string;
  scope?: string;
}

export interface OidcUserInfo {
  sub: string;
  preferred_username?: string;
  name?: string;
  picture?: string;
  profile?: string;
}

export interface OidcSession {
  baseUrl: string;
  clientId: string;
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  scope?: string;
  expiresAt: number; // epoch ms
  updatedAt: number; // epoch ms
  user?: {
    sub?: string;
    uid?: number;
    username: string;
    level?: number;
    levelName?: string;
  };
}
