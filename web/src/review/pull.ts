import { compare } from './compare'
import { pinned, repoUrl, request, type Snapshot } from './revisions'
import type { Pair } from './HistoryDialog'

export interface Pull {
  repository: string
  number: number
  title: string
  author: string
  description: string
  baseTip: string
  mergeBase: string
  headRepository: string
  head: string
}

export const pullUrl = (p: Pick<Pull, 'repository' | 'number'>) => repoUrl(p.repository) + '/pull/' + p.number
export const validName = (value: string) =>
  /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100}$/i.test(value) && !['.', '..'].includes(value.split('/')[1])
export const validSha = (value: string) => /^[0-9a-f]{40}$/.test(value)
export const staticDemo = import.meta.env.MODE === 'demo'

export function comparison(pair: Pair, pull?: Pull) {
  return { pair, pull, review: compare(pair[0].graph, pair[1].graph) }
}

type Progress = (label: string) => void
export async function publicPair(repository: string, before: string, after: string, signal: AbortSignal,
  progress: Progress, pull?: Pull) {
  const resolve = async (name: string, sha: string, label: string): Promise<Snapshot> => {
    try {
      const update = (step: string) => progress(label + ' · ' + sha.slice(0, 7) + ' · ' + step)
      update('Opening snapshot')
      return await pinned(name, { sha, message: label, author: '', date: '' }, signal, update)
    } catch (error) {
      throw new Error(label + ' ' + sha.slice(0, 7) + ' in ' + name + ' is unavailable. ' +
        (error instanceof Error ? error.message : 'Check the public commit and retry.'))
    }
  }
  const base = await resolve(repository, before, pull ? 'Merge base' : 'Before')
  signal.throwIfAborted()
  const head = await resolve(pull?.headRepository ?? repository, after, 'Head')
  signal.throwIfAborted()
  return comparison([base, head], pull)
}

export async function openPull(url: string, signal: AbortSignal, progress: Progress,
  expected?: { before: string; after: string }) {
  const pull = await request<Pull>({ action: 'pull', url: url.trim() }, signal, progress)
  if (!validName(pull.repository) || !validName(pull.headRepository) || !validSha(pull.mergeBase) ||
      !validSha(pull.head) || !validSha(pull.baseTip) || !Number.isSafeInteger(pull.number) || pull.number <= 0)
    throw new Error('GitHub did not return valid public pull request revisions.')
  if (expected && (pull.mergeBase !== expected.before || pull.head !== expected.after))
    throw new Error('This shared PR review is stale. The merge base or head changed. Import the PR again for its current comparison.')
  return publicPair(pull.repository, pull.mergeBase, pull.head, signal, progress, pull)
}
