declare module "node:fs/promises" {
  export function mkdir(path: string, options?: { recursive?: boolean }): Promise<string | undefined>
  export function readFile(path: string, encoding: "utf8"): Promise<string>
  export function writeFile(path: string, data: string, encoding: "utf8"): Promise<void>
}

declare module "node:os" {
  const os: {
    homedir(): string
  }
  export default os
}

declare module "node:path" {
  const path: {
    dirname(value: string): string
    join(...parts: string[]): string
  }
  export default path
}

declare const process: {
  env: Record<string, string | undefined>
}
