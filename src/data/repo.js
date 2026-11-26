/* a repository named the way people paste it: https://github.com/owner/name, with .git, a /tree/... tail or a
 * query, or just owner/name. gives { forge, owner, name } or null. only GitHub in this version; the forge is named so
 * that GitLab and Codeberg can come in beside it as sources of their own */

const NAME = /^[A-Za-z0-9_.-]{1,100}$/;

export function parseRepo(input) {
  let s = String(input || '').trim();
  if (!s) {
    return null;
  }
  s = s.replace(/^git\+/, '').replace(/^git@github\.com:/i, 'https://github.com/');
  const forge = 'github';
  const url = /^(?:https?:\/\/)?(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})\/(.*)$/i.exec(s);
  if (url) {
    const host = url[1].toLowerCase();
    if (host !== 'github.com') {
      return null;
    }
    s = url[2];
  }
  s = s.replace(/[?#].*$/, '');
  const parts = s.split('/').filter(Boolean);
  if (parts.length < 2) {
    return null;
  }
  const owner = parts[0];
  const name = parts[1].replace(/\.git$/i, '');
  if (!NAME.test(owner) || !NAME.test(name) || owner.startsWith('.') || name === '.' || name === '..') {
    return null;
  }
  return { forge, owner, name };
}

export const repoKey = (r) => `${r.forge}:${r.owner}/${r.name}`.toLowerCase();
