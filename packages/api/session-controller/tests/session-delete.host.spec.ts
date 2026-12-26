/** 会话删除委托给工作区注册表，连带清理子会话并保留独立分叉。 @module */
import { Context } from '@deepseek-ai/cordis'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { SESSION_FORMAT_VERSION, SessionId, type SessionOrigin } from '@deepseek-ai/dsh-session'
import Storage from '@deepseek-ai/dsh-storage'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import * as JsonStorage from '@deepseek-ai/dsh-storage-json'
import WorkspaceRegistry from '@deepseek-ai/dsh-workspace'
import { expect, it, onTestFinished, vi } from 'vitest'
import { createSessionTestController, mountTestPersistence, storeSession } from './test-remote.ts'

async function fixture() {
  const ctx = new Context()
  const storageRoot = await mkdtemp(join(tmpdir(), 'dsh-session-delete-storage-'))
  onTestFinished(async () => {
    await ctx.fiber.dispose()
    await rm(storageRoot, { recursive: true, force: true })
  })
  await mountAgentLoopTestDependencies(ctx)
  await mountTestPersistence(ctx)
  await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(Storage)
  await ctx.plugin(JsonStorage, { root: storageRoot })
  const storageDomain = new DomainFacility(ctx, { backend: 'json', routes: {} })
  ctx.storage.mount('domain', storageDomain)
  ctx.provide('storageDomain', storageDomain)
  await ctx.plugin(WorkspaceRegistry)
  const controller = await createSessionTestController(ctx, {
    defaultModelSelection: () => ({ provider: 'fixture', model: 'fixture-model' }), cwd: '/tmp',
  })
  const removed: string[] = []
  ctx.on('api-session/removed', (id) => { removed.push(id) })
  const store = (id: string, extra: { parentSession?: SessionId; origin?: SessionOrigin } = {}) => storeSession(ctx, {
    id: SessionId(id), version: SESSION_FORMAT_VERSION, createdAt: 1, isSeeded: false, cwd: '/workspace', ...extra,
  }, [])
  return { ctx, controller, removed, store }
}

it('委托注册表删除整个会话目录，清理置顶/归档并派发移除通知', async () => {
  const { ctx, controller, removed, store } = await fixture()
  const target = await store('delete-target')
  const other = await store('delete-other')
  await ctx.workspaceRegistry.pinSession(target.id)
  await ctx.workspaceRegistry.archiveSession(target.id)
  const path = (await ctx.sessionPersistence.stat(target.id))?.location?.path
  if (path === undefined) throw new Error('缺少日志文件路径')
  await expect(controller.delete({ sessionId: target.id })).resolves.toEqual({ deleted: true })
  expect(existsSync(dirname(path))).toBe(false)
  expect(await readdir(dirname(dirname(path)))).toHaveLength(1)
  expect((await ctx.sessionPersistence.list()).map(row => row.header.id)).toEqual([other.id])
  expect(removed).toEqual([target.id])
  expect(ctx.workspaceRegistry.pinnedSessionIds).not.toContain(target.id)
  expect(ctx.workspaceRegistry.archivedSessionIds).not.toContain(target.id)
})

it('连带删除 subagent 与 side 子会话，保留独立普通分叉', async () => {
  const { ctx, controller, removed, store } = await fixture()
  const parent = await store('delete-parent')
  const child = await store('delete-subagent', { parentSession: parent.id, origin: 'subagent' })
  const side = await store('delete-side', { parentSession: parent.id, origin: 'side' })
  const fork = await store('delete-fork', { parentSession: parent.id })
  await expect(controller.delete({ sessionId: parent.id })).resolves.toEqual({ deleted: true })
  expect((await ctx.sessionPersistence.list()).map(row => row.header.id)).toEqual([fork.id])
  expect(removed).toHaveLength(3)
  expect(new Set(removed)).toEqual(new Set([parent.id, child.id, side.id]))
})

it('写锁被占用时拒绝删除，历史和列表关联不变', async () => {
  const { ctx, controller, removed, store } = await fixture()
  const target = await store('delete-held')
  await ctx.workspaceRegistry.pinSession(target.id)
  const writer = await ctx.sessionPersistence.open(target.id, 'write')
  await expect(controller.delete({ sessionId: target.id })).rejects.toMatchObject({ name: 'SessionAlreadyOwnedError' })
  await writer.close()
  expect(await ctx.sessionPersistence.stat(target.id)).toBeDefined()
  expect(removed).toEqual([])
  expect(ctx.workspaceRegistry.pinnedSessionIds).toContain(target.id)
})

it('后端不支持删除时在停止任务前拒绝', async () => {
  const { ctx, controller, store } = await fixture()
  const target = await store('delete-unsupported')
  const stopped = vi.fn()
  ctx.on('workspace/session-stop', stopped)
  vi.spyOn(ctx.sessionPersistence, 'capabilities').mockReturnValue({ delete: false })
  await expect(controller.delete({ sessionId: target.id })).rejects.toMatchObject({ code: 'gateway/internal' })
  expect(stopped).not.toHaveBeenCalled()
  expect(await ctx.sessionPersistence.stat(target.id)).toBeDefined()
})
