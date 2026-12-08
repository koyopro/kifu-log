/**
 * 碁録のテーブル定義。api/_lib/db.ts が最初の問い合わせの前に流す（create ... if not exists）。
 * 手で用意したいときは `npm run schema` で SQL を書き出せる。
 */
export const SCHEMA_SQL = String.raw`
-- 碁録のテーブル定義。api/_lib/db.ts が起動時に同じ内容を流す（create ... if not exists）。
--
-- 個人情報を持たない方針:
--   - ユーザーはユーザー名だけ。メールアドレス・氏名は受け取らない
--   - ログインはパスキー。全端末をなくしたときはリカバリーコードで入り直す
--   - Google の紐付けは希望者だけ。受け取るのは識別子(sub)だけで、それもハッシュにして持つ

create table if not exists users (
  id               uuid primary key default gen_random_uuid(),
  username         text not null,
  -- WebAuthn の user.id（ランダム。users.id とは別にする）
  webauthn_user_id text not null unique,
  recovery_failures int not null default 0,
  recovery_failed_at timestamptz,
  created_at       timestamptz not null default now()
);
create unique index if not exists users_username_idx on users (lower(username));

create table if not exists passkeys (
  -- credential ID（base64url）
  id           text primary key,
  user_id      uuid not null references users (id) on delete cascade,
  public_key   bytea not null,
  counter      bigint not null default 0,
  transports   text[] not null default '{}',
  -- 「iPhone」「Mac の Chrome」など、利用者が見分けるための名前
  name         text not null default '',
  backed_up    boolean not null default false,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);
create index if not exists passkeys_user_idx on passkeys (user_id);

create table if not exists recovery_codes (
  user_id   uuid not null references users (id) on delete cascade,
  code_hash text not null,
  used_at   timestamptz,
  primary key (user_id, code_hash)
);

create table if not exists sessions (
  -- トークンそのものは持たず sha256 だけ
  token_hash   text primary key,
  user_id      uuid not null references users (id) on delete cascade,
  label        text not null default '',
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at   timestamptz not null
);
create index if not exists sessions_user_idx on sessions (user_id);

-- パスキー登録・ログイン・端末追加・Google 連携の一時的な状態（数分で切れる）
create table if not exists auth_challenges (
  id         text primary key,
  purpose    text not null,
  challenge  text not null default '',
  user_id    uuid references users (id) on delete cascade,
  data       jsonb not null default '{}',
  expires_at timestamptz not null
);

create table if not exists google_links (
  sub_hash   text primary key,
  user_id    uuid not null unique references users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- 端末間で同期するデータ。kind = game / analysis / filter / account / setting
-- rev は全体で増え続ける番号で、端末は「最後に受け取った rev」以降の変更を取りに来る
create sequence if not exists records_rev_seq;
create table if not exists records (
  user_id    uuid not null references users (id) on delete cascade,
  kind       text not null,
  id         text not null,
  data       jsonb,
  deleted    boolean not null default false,
  rev        bigint not null default nextval('records_rev_seq'),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, id)
);
create index if not exists records_user_rev_idx on records (user_id, rev);
`
