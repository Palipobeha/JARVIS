// GitHub: vytváranie repozitárov a súborov
async function gh(token, url, opts = {}) {
  if (!token) throw new Error("Chýba GitHub token v nastaveniach.");
  const res = await fetch("https://api.github.com" + url, {
    ...opts,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(opts.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${data.message || res.statusText}`);
  return data;
}

function b64(text) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

export async function listRepos(token) {
  const data = await gh(token, "/user/repos?per_page=30&sort=updated");
  return data.map((r) => ({ name: r.full_name, private: r.private, url: r.html_url, description: r.description }));
}

export async function createRepo(token, { name, description, private: priv = true, files = [] }) {
  const repo = await gh(token, "/user/repos", {
    method: "POST",
    body: JSON.stringify({ name, description, private: priv, auto_init: true }),
  });
  const written = [];
  for (const f of files) {
    await putFile(token, { repo: repo.full_name, path: f.path, content: f.content, message: `Pridaj ${f.path}` });
    written.push(f.path);
  }
  return { repo: repo.full_name, url: repo.html_url, files: written };
}

export async function putFile(token, { repo, path, content, message }) {
  let sha;
  try {
    const existing = await gh(token, `/repos/${repo}/contents/${encodeURI(path)}`);
    sha = existing.sha;
  } catch {}
  const r = await gh(token, `/repos/${repo}/contents/${encodeURI(path)}`, {
    method: "PUT",
    body: JSON.stringify({ message: message || `Aktualizuj ${path}`, content: b64(content), sha }),
  });
  return { path, url: r.content?.html_url };
}
