/** 组合的图标侧条选项在配置入口验证。 */
import { Context, type Events } from '@deepseek-ai/cordis'
import type { IndexInjection } from '@deepseek-ai/dsh-host-webserver'
import { expect, it } from 'vitest'
import { apply as nodeApply, Config } from '@deepseek-ai/dsh-client-ui-layout'
import { LAYOUT_CONFIG_GLOBAL } from '../src/page-config.ts'

it('空配置按标准 Schema 沿用平台行为，侧条值必须为布尔值', () => {
  expect(Config['~standard'].validate(undefined)).toEqual({ value: { keepSidebarRail: false } })
  expect(Config['~standard'].validate(null)).toEqual({ value: { keepSidebarRail: false } })
  expect(Config['~standard'].validate({ keepSidebarRail: true })).toEqual({ value: { keepSidebarRail: true } })
  expect(Config['~standard'].validate({ keepSidebarRail: false })).toEqual({ value: { keepSidebarRail: false } })
  for (const input of [[], 'rail', { keepSidebarRail: 1 }]) expect(Config['~standard'].validate(input)).toHaveProperty('issues')
})

it('宿主通过初始化表向客户端传递布局选项', async () => {
  const ctx = new Context()
  const fiber = ctx.plugin((child) => { nodeApply(child, { keepSidebarRail: true }) })
  await fiber.await()
  const table: IndexInjection[] = []
  const peer = { principal: { kind: 'owner' } } as Parameters<Events['webserver/index-inject']>[1]
  ctx.emit('webserver/index-inject', table, peer)
  expect(table).toEqual([{ kind: 'global', name: LAYOUT_CONFIG_GLOBAL, value: { keepSidebarRail: true } }])
  await fiber.dispose()
  const disposed: IndexInjection[] = []
  ctx.emit('webserver/index-inject', disposed, peer)
  expect(disposed).toEqual([])
})
