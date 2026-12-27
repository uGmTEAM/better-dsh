/**
 * Persisted multi-session groups: membership, group messages, a shared task
 * board and a shared workspace path. Session working directories are never
 * changed here; child sessions created by the plugin choose the group workspace
 * as their own cwd while existing sessions keep their original cwd.
 */

import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const STATE_VERSION = 1

function now() {
  return new Date().toISOString()
}

function shortId(prefix) {
  return `${prefix}-${randomUUID().slice(0, 8)}`
}

function loadState(file) {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    if (raw !== null && typeof raw === 'object' && raw.groups !== null && typeof raw.groups === 'object') {
      return { version: STATE_VERSION, groups: raw.groups }
    }
  } catch {
    // Missing or malformed bookkeeping starts empty.
  }
  return { version: STATE_VERSION, groups: {} }
}

/**
 * Create the group store over one local directory. All mutations are
 * synchronous so one Host process cannot interleave a read-modify-write.
 */
export function createGroupStore(directory) {
  const file = join(directory, 'groups.json')
  let state = loadState(file)

  const save = () => {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
  }
  const ensureGroup = (groupId) => {
    const group = state.groups[String(groupId)]
    if (group === undefined) throw new Error(`session group not found: ${String(groupId)}`)
    return group
  }
  const ensureMember = (group, sessionId) => {
    const member = group.members[String(sessionId)]
    if (member === undefined) throw new Error(`this session is not a member of group ${group.id}`)
    return member
  }
  const memberList = (group) => Object.values(group.members)
  const unreadCount = (group, sessionId) => group.messages.filter(
    (message) => message.recipients.includes(String(sessionId)) && !message.readBy.includes(String(sessionId)),
  ).length
  const summary = (group, sessionId) => ({
    id: group.id,
    name: group.name,
    workspace: group.workspace,
    createdAt: group.createdAt,
    memberCount: memberList(group).length,
    taskCount: group.tasks.length,
    unreadCount: sessionId === undefined ? 0 : unreadCount(group, sessionId),
    role: sessionId === undefined ? null : group.members[String(sessionId)]?.role ?? null,
  })
  const recentMessages = (group, limit = 50) => group.messages.slice(-Math.max(1, Math.min(500, limit)))
  const findSharedGroup = (left, right) => Object.values(state.groups).find(
    (group) => group.members[String(left)] !== undefined && group.members[String(right)] !== undefined,
  )

  return {
    file,

    create({ name, workspace, sessionId, agent }) {
      const id = shortId('g')
      const workspacePath = workspace !== undefined && typeof workspace === 'string' && workspace.trim().length > 0
        ? resolve(workspace.trim())
        : join(directory, 'groups', id, 'workspace')
      mkdirSync(workspacePath, { recursive: true })
      const group = {
        id,
        name: typeof name === 'string' && name.trim().length > 0 ? name.trim().slice(0, 120) : `group-${id.slice(-4)}`,
        createdAt: now(),
        createdBy: String(sessionId),
        workspace: workspacePath,
        members: {},
        messages: [],
        tasks: [],
      }
      group.members[String(sessionId)] = {
        sessionId: String(sessionId),
        agent: String(agent ?? 'agent'),
        role: 'lead',
        joinedAt: now(),
      }
      state.groups[id] = group
      save()
      return group
    },

    join(groupId, { sessionId, agent, role = 'member', parentSessionId }) {
      const group = ensureGroup(groupId)
      const id = String(sessionId)
      if (group.members[id] !== undefined) {
        group.members[id].agent = String(agent ?? group.members[id].agent)
        if (parentSessionId !== undefined) group.members[id].parentSessionId = String(parentSessionId)
        save()
        return group.members[id]
      }
      const member = {
        sessionId: id,
        agent: String(agent ?? 'agent'),
        role: role === 'child' ? 'child' : 'member',
        ...(parentSessionId !== undefined ? { parentSessionId: String(parentSessionId) } : {}),
        joinedAt: now(),
      }
      group.members[id] = member
      save()
      return member
    },

    touchMember(groupId, sessionId, agent) {
      const group = ensureGroup(groupId)
      const member = group.members[String(sessionId)]
      if (member === undefined) return
      if (typeof agent === 'string' && agent.length > 0 && member.agent !== agent) {
        member.agent = agent
        save()
      }
    },

    leave(groupId, sessionId) {
      const group = ensureGroup(groupId)
      delete group.members[String(sessionId)]
      save()
      return group
    },

    remove(groupId) {
      const group = ensureGroup(groupId)
      delete state.groups[group.id]
      save()
      return group.id
    },

    group(groupId) {
      return ensureGroup(groupId)
    },

    member(groupId, sessionId) {
      return ensureGroup(groupId).members[String(sessionId)]
    },

    members(groupId) {
      return memberList(ensureGroup(groupId))
    },

    listFor(sessionId, all = false) {
      const id = String(sessionId)
      return Object.values(state.groups)
        .filter((group) => all || group.members[id] !== undefined)
        .map((group) => summary(group, id))
        .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
    },

    info(groupId, sessionId) {
      const group = ensureGroup(groupId)
      if (sessionId !== undefined && group.members[String(sessionId)] === undefined) {
        throw new Error(`this session is not a member of group ${group.id}`)
      }
      return {
        ...summary(group, sessionId),
        createdBy: group.createdBy,
        members: memberList(group),
        tasks: group.tasks,
        recentMessages: recentMessages(group, 30),
      }
    },

    appendMessage(groupId, { from, text, recipients }) {
      const group = ensureGroup(groupId)
      ensureMember(group, from.sessionId)
      const memberIds = new Set(Object.keys(group.members))
      const targets = [...new Set((recipients ?? []).map(String))].filter(
        (id) => id !== String(from.sessionId) && memberIds.has(id),
      )
      const message = {
        id: shortId('m'),
        groupId: group.id,
        at: now(),
        from: { sessionId: String(from.sessionId), agent: String(from.agent ?? 'agent') },
        text: String(text ?? ''),
        recipients: targets,
        readBy: [],
      }
      group.messages.push(message)
      if (group.messages.length > 2000) group.messages.splice(0, group.messages.length - 2000)
      save()
      return message
    },

    markRead(groupId, messageId, sessionId) {
      const group = ensureGroup(groupId)
      const message = group.messages.find((item) => item.id === String(messageId))
      if (message === undefined) return
      const id = String(sessionId)
      if (!message.recipients.includes(id)) return
      if (!message.readBy.includes(id)) {
        message.readBy.push(id)
        save()
      }
    },

    inbox(sessionId, groupId, markRead = false) {
      const id = String(sessionId)
      const groups = groupId !== undefined && groupId !== null && String(groupId).length > 0
        ? [ensureGroup(groupId)].filter((group) => group.members[id] !== undefined)
        : Object.values(state.groups).filter((group) => group.members[id] !== undefined)
      const items = []
      for (const group of groups) {
        for (const message of group.messages) {
          if (!message.recipients.includes(id) || message.readBy.includes(id)) continue
          items.push({
            groupId: group.id,
            groupName: group.name,
            id: message.id,
            at: message.at,
            from: message.from,
            text: message.text,
          })
          if (markRead) message.readBy.push(id)
        }
      }
      if (markRead) save()
      return items.sort((left, right) => left.at.localeCompare(right.at))
    },

    history(groupId, sessionId, limit = 50) {
      const group = ensureGroup(groupId)
      ensureMember(group, sessionId)
      return recentMessages(group, limit)
    },

    findSharedGroup(left, right) {
      return findSharedGroup(left, right)
    },

    createTask(groupId, { subject, description, assigneeSessionId, createdBy }) {
      const group = ensureGroup(groupId)
      if (assigneeSessionId !== undefined && group.members[String(assigneeSessionId)] === undefined) {
        throw new Error(`assignee is not a member of group ${group.id}: ${String(assigneeSessionId)}`)
      }
      const task = {
        id: shortId('t'),
        groupId: group.id,
        subject: String(subject ?? '').trim().slice(0, 200),
        description: String(description ?? ''),
        status: 'pending',
        ...(assigneeSessionId !== undefined ? { assigneeSessionId: String(assigneeSessionId) } : {}),
        createdBy: {
          sessionId: String(createdBy.sessionId),
          agent: String(createdBy.agent ?? 'agent'),
        },
        createdAt: now(),
        updatedAt: now(),
      }
      if (task.subject.length === 0) throw new Error('task subject is required')
      group.tasks.push(task)
      save()
      return task
    },

    listTasks(groupId, sessionId) {
      const group = ensureGroup(groupId)
      ensureMember(group, sessionId)
      return group.tasks
    },

    updateTask(groupId, taskId, patch) {
      const group = ensureGroup(groupId)
      const task = group.tasks.find((item) => item.id === String(taskId))
      if (task === undefined) throw new Error(`task not found: ${String(taskId)}`)
      if (patch.status !== undefined) {
        if (!['pending', 'in_progress', 'completed'].includes(patch.status)) {
          throw new Error('task status must be pending, in_progress or completed')
        }
        task.status = patch.status
      }
      if (patch.assigneeSessionId !== undefined) {
        if (patch.assigneeSessionId === null || patch.assigneeSessionId === '') {
          delete task.assigneeSessionId
        } else {
          if (group.members[String(patch.assigneeSessionId)] === undefined) {
            throw new Error(`assignee is not a member of group ${group.id}: ${String(patch.assigneeSessionId)}`)
          }
          task.assigneeSessionId = String(patch.assigneeSessionId)
        }
      }
      if (patch.subject !== undefined) task.subject = String(patch.subject).trim().slice(0, 200)
      if (patch.description !== undefined) task.description = String(patch.description)
      task.updatedAt = now()
      save()
      return task
    },

    summary(groupId, sessionId) {
      return summary(ensureGroup(groupId), sessionId)
    },
  }
}
