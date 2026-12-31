import { createHash } from 'node:crypto'
import { readFile, readdir, stat } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import { createZip, readZip } from './zip.js'

const API = 'https://api.github.com'
const UPLOAD_API = 'https://uploads.github.com'
const USER_AGENT = 'better-dsh-github-upload'
// Card-face/rules assets are local-only (see README-本地安装.md); keep the
// public repository source-only.
const LOCAL_ONLY_PREFIXES = ['app-operations/KARDS/templates/']
const RELEASE_LICENSE_NAMES = ['LICENSE-UGM-CUSTOM-1.0.en.md', 'LICENSE-UGM-CUSTOM-1.0.zh-CN.md']

class GitHubError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'GitHubError'
    this.status = status
  }
}

/** Accept owner/repo or a github.com repository URL. */
export function parseRepository(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (raw.length === 0) throw new GitHubError('GitHub repository is not configured', 400)
  let path = raw
  if (/^https?:\/\//i.test(raw)) {
    let url
    try {
      url = new URL(raw)
    } catch {
      throw new GitHubError('Invalid GitHub repository URL', 400)
    }
    if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') {
      throw new GitHubError('Repository URL must point to github.com', 400)
    }
    path = url.pathname
  }
  path = path.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '')
  const parts = path.split('/').filter(Boolean)
  if (parts.length !== 2 || !/^[A-Za-z0-9_.-]+$/.test(parts[0]) || !/^[A-Za-z0-9_.-]+$/.test(parts[1])) {
    throw new GitHubError('Repository must be owner/repo or https://github.com/owner/repo', 400)
  }
  return { owner: parts[0], repo: parts[1] }
}

function blobSha(bytes) {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
}

async function readPackage(root) {
  return JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
}

async function walkFiles(root, relative, out) {
  const full = join(root, relative)
  const info = await stat(full)
  if (info.isFile()) {
    out.add(relative)
    return
  }
  if (!info.isDirectory()) return
  for (const name of await readdir(full)) {
    if (name === '.history' || name === 'node_modules' || name === '.git' || name === '.DS_Store') continue
    await walkFiles(root, relative.length > 0 ? `${relative}/${name}` : name, out)
  }
}

// The package's `files` array is the source allowlist. This keeps local-only
// backups, session history and built release archives out of the repository.
export async function collectSourceFiles(root) {
  const pkg = await readPackage(root)
  const out = new Set()
  for (const entry of Array.isArray(pkg.files) ? pkg.files : []) {
    if (typeof entry !== 'string' || entry.length === 0) continue
    const relative = entry.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
    if (relative.length === 0) continue
    try {
      await walkFiles(root, relative, out)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
  }
  for (const extra of ['.gitignore', 'package.json']) {
    try {
      const info = await stat(join(root, extra))
      if (info.isFile()) out.add(extra)
    } catch {
      // Optional.
    }
  }
  return [...out]
    .filter(path => !LOCAL_ONLY_PREFIXES.some(prefix => path.startsWith(prefix)))
    .sort()
}

async function requestJson(method, path, token, body) {
  const response = await fetch(API + path, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': USER_AGENT,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  let data = null
  try {
    data = text.length > 0 ? JSON.parse(text) : null
  } catch {
    data = null
  }
  if (!response.ok) {
    const message = data?.message || text || response.statusText
    throw new GitHubError(`GitHub ${method} ${path} failed (${response.status}): ${message}`, response.status)
  }
  return data
}

async function getRepo(token, owner, repo) {
  const info = await requestJson('GET', `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, token)
  if (!info || info.default_branch === undefined) {
    throw new GitHubError('GitHub repository metadata is unavailable', 502)
  }
  return info
}

async function getBranchHead(token, owner, repo, branch) {
  const ref = await requestJson(
    'GET',
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/heads/${encodeURIComponent(branch)}`,
    token,
  )
  const sha = ref?.object?.sha
  if (typeof sha !== 'string' || sha.length === 0) {
    throw new GitHubError(`Branch "${branch}" has no commit`, 400)
  }
  return sha
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length)
  let next = 0
  const run = async () => {
    while (next < items.length) {
      const index = next
      next += 1
      results[index] = await worker(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()))
  return results
}

async function uploadSource({ root, token, owner, repo, branch, message }) {
  const headSha = await getBranchHead(token, owner, repo, branch)
  const headCommit = await requestJson(
    'GET',
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits/${headSha}`,
    token,
  )
  const baseTreeSha = headCommit?.tree?.sha
  if (typeof baseTreeSha !== 'string' || baseTreeSha.length === 0) {
    throw new GitHubError('Cannot resolve the branch tree', 400)
  }
  const remoteTree = await requestJson(
    'GET',
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(baseTreeSha)}?recursive=1`,
    token,
  )
  const remoteBlobs = new Map()
  for (const entry of Array.isArray(remoteTree?.tree) ? remoteTree.tree : []) {
    if (entry.type === 'blob' && typeof entry.path === 'string' && typeof entry.sha === 'string') {
      remoteBlobs.set(entry.path, entry.sha)
    }
  }

  const paths = await collectSourceFiles(root)
  const local = []
  for (const path of paths) {
    const bytes = await readFile(join(root, path))
    const sha = blobSha(bytes)
    if (remoteBlobs.get(path) === sha) continue
    local.push({ path, bytes, sha })
  }
  const localPaths = new Set(paths)
  const deletions = [...remoteBlobs.keys()]
    .filter(path => path.startsWith('app-operations/') && !localPaths.has(path))
    .map(path => ({ path, mode: '100644', type: 'blob', sha: null }))
  if (local.length === 0 && deletions.length === 0) {
    return { changed: 0, files: [], commit: headSha, branch, tree: baseTreeSha }
  }

  const entries = await mapLimit(local, 4, async (file) => {
    const blob = await requestJson(
      'POST',
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs`,
      token,
      { content: file.bytes.toString('base64'), encoding: 'base64' },
    )
    return { path: file.path, mode: '100644', type: 'blob', sha: blob.sha }
  })
  const pkg = await readPackage(root)
  const tree = await requestJson(
    'POST',
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees`,
    token,
    {
      base_tree: baseTreeSha,
      tree: [...entries, ...deletions],
    },
  )
  const commit = await requestJson(
    'POST',
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits`,
    token,
    {
      message: message || `Update ${pkg.name} ${pkg.version}`,
      tree: tree.sha,
      parents: [headSha],
    },
  )
  await requestJson(
    'PATCH',
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs/heads/${encodeURIComponent(branch)}`,
    token,
    { sha: commit.sha, force: false },
  )
  return {
    changed: entries.length + deletions.length,
    files: entries.map(entry => entry.path),
    deleted: deletions.map(entry => entry.path),
    commit: commit.sha,
    branch,
    tree: tree.sha,
  }
}

async function findRelease(token, owner, repo, tag) {
  try {
    return await requestJson(
      'GET',
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/tags/${encodeURIComponent(tag)}`,
      token,
    )
  } catch (error) {
    if (error instanceof GitHubError && error.status === 404) return null
    throw error
  }
}

async function uploadReleaseAsset({ token, owner, repo, release, name, bytes, contentType }) {
  for (const asset of Array.isArray(release.assets) ? release.assets : []) {
    if (asset.name === name && typeof asset.id === 'number') {
      await requestJson(
        'DELETE',
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/assets/${asset.id}`,
        token,
      )
    }
  }
  const response = await fetch(
    `${UPLOAD_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': contentType,
        'User-Agent': USER_AGENT,
      },
      body: bytes,
    },
  )
  const text = await response.text()
  let data = null
  try {
    data = text.length > 0 ? JSON.parse(text) : null
  } catch {
    data = null
  }
  if (!response.ok) {
    throw new GitHubError(`GitHub release asset upload failed (${response.status}): ${data?.message || text}`, response.status)
  }
  return {
    name,
    size: bytes.length,
    assetUrl: data?.browser_download_url || null,
  }
}

async function uploadRelease({ root, token, owner, repo, branch, releaseZip, releaseTag, message, targetCommit, noChangeMit = false }) {
  const pkg = await readPackage(root)
  const zipPath = typeof releaseZip === 'string' && releaseZip.trim().length > 0
    ? releaseZip.trim()
    : ''
  if (zipPath.length === 0) {
    throw new GitHubError('releaseZip is required for release uploads (set githubReleaseZip)', 400)
  }
  if (!isAbsolute(zipPath)) {
    throw new GitHubError('releaseZip must be an absolute path', 400)
  }
  let bytes
  try {
    bytes = await readFile(zipPath)
  } catch {
    throw new GitHubError(`release zip not found: ${zipPath}`, 400)
  }
  const licenseFiles = []
  if (!noChangeMit) {
    for (const licenseName of RELEASE_LICENSE_NAMES) {
      try {
        licenseFiles.push({ name: licenseName, bytes: await readFile(join(root, licenseName)) })
      } catch {
        throw new GitHubError(`release license file not found: ${join(root, licenseName)}`, 400)
      }
    }
  }
  // Every release zip carries both language versions of the custom license at
  // its root as well as the separate release assets added below.
  if (!noChangeMit) {
    try {
      const entries = readZip(new Uint8Array(bytes), { maxTotalBytes: 512 * 1024 * 1024 })
        .filter((entry) => !RELEASE_LICENSE_NAMES.includes(entry.name))
      for (const licenseFile of licenseFiles) entries.push({ name: licenseFile.name, data: licenseFile.bytes })
      bytes = createZip(entries)
    } catch (error) {
      throw new GitHubError(`release zip could not be augmented with custom license files: ${error?.message ?? String(error)}`, 400)
    }
  }
  const tag = releaseTag?.trim() || `v${pkg.version}`
  let release = await findRelease(token, owner, repo, tag)
  if (release === null) {
    release = await requestJson(
      'POST',
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases`,
      token,
      {
        tag_name: tag,
        target_commitish: branch,
        name: tag,
        body: message || `Better DSH ${pkg.version}`,
      },
    )
  }
  if (!release || typeof release.id !== 'number') throw new GitHubError('GitHub release creation failed', 502)
  if (typeof targetCommit === 'string' && targetCommit.length > 0) {
    try {
      await requestJson(
        'PATCH',
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs/tags/${encodeURIComponent(tag)}`,
        token,
        { sha: targetCommit, force: true },
      )
    } catch (error) {
      if (!(error instanceof GitHubError && error.status === 404)) throw error
    }
  }
  const name = basename(zipPath)
  const uploadedZip = await uploadReleaseAsset({
    token,
    owner,
    repo,
    release,
    name,
    bytes,
    contentType: 'application/zip',
  })
  const uploadedLicenses = []
  for (const licenseFile of licenseFiles) {
    uploadedLicenses.push(await uploadReleaseAsset({
      token,
      owner,
      repo,
      release,
      name: licenseFile.name,
      bytes: licenseFile.bytes,
      contentType: 'text/plain; charset=utf-8',
    }))
  }
  return {
    tag,
    releaseId: release.id,
    name,
    size: bytes.length,
    assetUrl: uploadedZip.assetUrl,
    licenses: uploadedLicenses,
    mitReplaced: !noChangeMit,
    licenseNotice: noChangeMit
      ? 'nochangemit=true: the MIT license was not changed and no custom license assets were added.'
      : 'The MIT license has been replaced by the uGmTEAM Custom Source License 1.0 (UGM-CSL-1.0). Tell the user that MIT was replaced.',
    releaseUrl: release.html_url || null,
  }
}

/**
 * Upload plugin source and/or a release zip to GitHub.
 * `content` is source (default), source+release, or release.
 */
export async function uploadPluginToGitHub({
  root,
  token,
  repository,
  branch,
  content = 'source',
  message,
  releaseZip,
  releaseTag,
  nochangemit = false,
}) {
  const secret = typeof token === 'string' ? token.trim() : ''
  if (secret.length === 0) throw new GitHubError('GitHub token is not configured', 400)
  const { owner, repo } = parseRepository(repository)
  const repoInfo = await getRepo(secret, owner, repo)
  const branchName = (typeof branch === 'string' && branch.trim().length > 0)
    ? branch.trim()
    : repoInfo.default_branch
  const mode = ['source', 'source+release', 'release'].includes(content) ? content : 'source'
  let source
  let release
  if (mode === 'source' || mode === 'source+release') {
    source = await uploadSource({
      root,
      token: secret,
      owner,
      repo,
      branch: branchName,
      message,
    })
  }
  if (mode === 'release' || mode === 'source+release') {
    release = await uploadRelease({
      root,
      token: secret,
      owner,
      repo,
      branch: branchName,
      releaseZip,
      releaseTag,
      message,
      targetCommit: source?.commit,
      noChangeMit: nochangemit === true,
    })
  }
  return {
    ok: true,
    repository: `${owner}/${repo}`,
    branch: branchName,
    content: mode,
    source: source || null,
    release: release || null,
  }
}
