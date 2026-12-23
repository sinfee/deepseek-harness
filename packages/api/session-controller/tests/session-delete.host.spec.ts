/** 会话删除经由持久化预留完成，失败时保留历史。 @module */
import { Context } from '@deepseek-ai/cordis'
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { SESSION_FORMAT_VERSION, SessionId } from '@deepseek-ai/dsh-session'
import { expect, it, onTestFinished, vi } from 'vitest'
import { createSessionTestController, mountTestPersistence, storeSession } from './test-remote.ts'

async function fixture() {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx)
  await mountTestPersistence(ctx)
  await mountAgentLoopTestHarness(ctx)
  const registry = {
    list: () => [], archivedSessionIds: [],
    unpinSession: vi.fn(async () => {}), unarchiveSession: vi.fn(async () => {}),
  }
  ctx.provide('workspaceRegistry', registry as never)
  const controller = await createSessionTestController(ctx, {
    defaultModelSelection: () => ({ provider: 'fixture', model: 'fixture-model' }), cwd: '/tmp',
  })
  const removed: string[] = []
  ctx.on('api-session/removed', (id) => { removed.push(id) })
  const store = (id: string) => storeSession(ctx, {
    id: SessionId(id), version: SESSION_FORMAT_VERSION, createdAt: 1, isSeeded: false, cwd: '/workspace',
  }, [])
  return { ctx, controller, registry, removed, store }
}

it('通过预留删除整个会话目录，保留其他会话并清理关联', async () => {
  const { ctx, controller, registry, removed, store } = await fixture()
  const target = await store('delete-target')
  const other = await store('delete-other')
  const path = (await ctx.sessionPersistence.stat(target.id))?.location?.path
  if (path === undefined) throw new Error('缺少日志文件路径')
  await expect(controller.delete({ sessionId: target.id })).resolves.toEqual({ deleted: true })
  expect(existsSync(dirname(path))).toBe(false)
  expect(await readdir(dirname(dirname(path)))).toHaveLength(1)
  expect((await ctx.sessionPersistence.list()).map(row => row.header.id)).toEqual([other.id])
  expect(removed).toEqual([target.id])
  expect(registry.unpinSession).toHaveBeenCalledWith(target.id)
  expect(registry.unarchiveSession).toHaveBeenCalledWith(target.id)
})

it('写锁被占用时拒绝删除，历史和列表关联不变', async () => {
  const { ctx, controller, registry, removed, store } = await fixture()
  const target = await store('delete-held')
  const writer = await ctx.sessionPersistence.open(target.id, 'write')
  await expect(controller.delete({ sessionId: target.id })).rejects.toMatchObject({ name: 'SessionAlreadyOwnedError' })
  await writer.close()
  expect(await ctx.sessionPersistence.stat(target.id)).toBeDefined()
  expect(removed).toEqual([])
  expect(registry.unpinSession).not.toHaveBeenCalled()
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
