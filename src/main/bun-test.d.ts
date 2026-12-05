declare module 'bun:test' {
  export const test: {
    (name: string, fn: () => Promise<void> | void): void
    serial(name: string, fn: () => Promise<void> | void): void
  }

  export function expect(actual: unknown): {
    toEqual(expected: unknown): void
  }

  export const mock: {
    module(specifier: string, factory: () => object): void
  }
}
