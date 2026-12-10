function serialize(value: unknown): string {
  try {
    return JSON.stringify(value)
  } catch {
    return '[unserializable]'
  }
}

function writeRpcLog(message: string): void {
  if (!import.meta.env.DEV) {
    return
  }

  // MessagePort traffic does not show up in the Network panel.
  // oxlint-disable-next-line eslint/no-console
  console.info(message)
}

export async function traceRpc<T>(
  side: 'client' | 'server',
  path: ReadonlyArray<string>,
  input: unknown,
  next: () => Promise<T>
): Promise<T> {
  if (!import.meta.env.DEV) {
    return next()
  }

  const name = path.join('.')
  // Skip high-frequency terminal keystrokes and resize chatter in dev RPC logs.
  // 在开发日志中跳过高频的终端输入与尺寸调整调用，避免刷屏。
  if (name === 'terminal.write' || name === 'terminal.resize' || name === 'provider.updateConfig') {
    return next()
  }

  const started = performance.now()

  try {
    const output = await next()
    writeRpcLog(`${side} ${name} ${Math.round(performance.now() - started)}ms ${serialize(input)}`)
    return output
  } catch (error) {
    writeRpcLog(
      `${side} ${name} failed ${Math.round(performance.now() - started)}ms ${serialize(input)} ${serialize(error)}`
    )
    throw error
  }
}
