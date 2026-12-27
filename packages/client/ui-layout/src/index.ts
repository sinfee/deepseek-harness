/** Host loader entry for the browser-only layout plugin. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import z from '@deepseek-ai/schemastery'
import { LAYOUT_CONFIG_GLOBAL, type Config } from './page-config.ts'
export type { Config } from './page-config.ts'

/** 校验布局组合选项，并将其传递给客户端。 */
export const Config = z.object({
  keepSidebarRail: z.boolean().default(false),
}).default({ keepSidebarRail: false })

/** 在客户端插件加载前传递公开的布局选项。 */
export function apply(ctx: Context, config: Config): void {
  ctx.on('webserver/index-inject', (table) => {
    table.push({ kind: 'global', name: LAYOUT_CONFIG_GLOBAL, value: { keepSidebarRail: config.keepSidebarRail === true } })
  })
}
