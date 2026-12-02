#!/usr/bin/env node
// post.json に掲載済みの全投稿について、スレッド（自己リプライのツリー）が伸びていないかを
// まとめて確認し、伸びた投稿だけ伸びた分を post.json に追加するスクリプト。
//
// X: tweets*.js アーカイブ（ローカル、非公開）から再計算する。続きのツイートは先に
//    tweets.js に入れておくこと（公式アーカイブの差し替え、または import-tweetdetail.mjs での取り込み）。
// Bluesky: AT Protocolの公開APIからその場で最新のスレッドを取得する。
//
// 掲載済みのツリーにあって最新の取得結果に無い投稿は消さずに残す（伸びた分を足すだけ）。
// 大ジャンル/小ジャンルは変更しない。
//
// 使い方:
//   node apps/sns-feed/scripts/refresh-posts.mjs              全投稿を確認して、伸びた分を反映
//   node apps/sns-feed/scripts/refresh-posts.mjs --dry-run    反映せず、伸びた投稿の一覧だけ表示
//   node apps/sns-feed/scripts/refresh-posts.mjs <検索語>      大ジャンル/小ジャンル/URL/本文に
//                                                             検索語を含む投稿だけを対象にする
//   node apps/sns-feed/scripts/refresh-posts.mjs --tails <検索語>
//       対象の投稿ごとに、ツリーの一番新しい末端ツイートのURLを表示する
//       （スレッドの続きを TweetDetail で取り込む時に、ブラウザで開くツイート）

import { readPosts, writePosts, resolvePostContent, countThreadNodes, countNewThreadNodes, mergeThreadNodes, latestLeaf } from './post-lib.mjs';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const showTails = args.includes('--tails');
const query = args.filter(a => !a.startsWith('--')).join(' ').trim();

const posts = await readPosts();
const targets = posts.filter(p => !query
  || [p.major, p.minor, p.url, p.text].some(v => (v || '').includes(query)));

if (targets.length === 0) {
  console.error(`「${query}」に一致する投稿がありません`);
  process.exit(1);
}

const label = p => `[${p.major} / ${p.minor}] ${p.url}`;
const preview = n => (n?.text || '').slice(0, 30).replace(/\n/g, ' ');

const grown = [];
const failed = [];
for (const post of targets) {
  let content;
  try {
    content = await resolvePostContent(post.url);
  } catch (err) {
    failed.push({ post, message: err.message });
    continue;
  }
  const added = countNewThreadNodes(content.replies, post.replies);
  if (added > 0) {
    const before = countThreadNodes(post.replies);
    if (!dryRun) {
      post.date = content.date || post.date;
      post.text = content.text;
      post.media = content.media;
      post.replies = mergeThreadNodes(post.replies, content.replies);
    }
    grown.push({ post, added, before });
  }
}

if (grown.length === 0) {
  console.log(`伸びたスレッドはありません（確認した投稿: ${targets.length}件）`);
} else {
  console.log(`伸びたスレッド: ${grown.length}件（確認した投稿: ${targets.length}件）`);
  for (const { post, added, before } of grown) {
    const leaf = latestLeaf(post.replies);
    console.log(`  +${added}件（${before}件 → ${before + added}件）${label(post)}`);
    if (!dryRun && leaf) console.log(`      最新: ${leaf.date} "${preview(leaf)}"`);
  }
  if (dryRun) {
    console.log('--dry-run のため post.json は変更していません');
  } else {
    await writePosts(posts);
    console.log('post.json に反映しました');
  }
}

if (failed.length > 0) {
  console.log(`\n取得できなかった投稿: ${failed.length}件`);
  for (const { post, message } of failed) console.log(`  ${label(post)}\n      ${message}`);
}

if (showTails) {
  console.log('\n--- 各スレッドの一番新しい末端（続きを取り込む時にブラウザで開くツイート） ---');
  for (const post of targets) {
    const leaf = latestLeaf(post.replies) || { url: post.url, date: post.date, text: post.text };
    console.log(`${label(post)}\n  ${leaf.date} ${leaf.url} "${preview(leaf)}"`);
  }
}
