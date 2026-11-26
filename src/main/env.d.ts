interface ImportMetaEnv {
  readonly MAIN_VITE_SPOTIFY_CLIENT_ID?: string
  readonly MAIN_VITE_YANDEX_CLIENT_ID?: string
  readonly MAIN_VITE_DISCORD_CLIENT_ID?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

declare module 'discord-rpc' {
  export interface PresenceButton {
    label: string
    url: string
  }
  export interface Presence {
    details?: string
    state?: string
    startTimestamp?: number | Date
    endTimestamp?: number | Date
    largeImageKey?: string
    largeImageText?: string
    smallImageKey?: string
    smallImageText?: string
    instance?: boolean
    buttons?: PresenceButton[]
  }
  export class Client {
    constructor(options: { transport: 'ipc' | 'websocket' })
    on(event: 'ready', listener: () => void): this
    on(event: 'disconnected', listener: () => void): this
    on(event: 'error', listener: (err: Error) => void): this
    on(event: string, listener: (...args: unknown[]) => void): this
    login(options: { clientId: string }): Promise<this>
    setActivity(args: Presence, pid?: number): Promise<unknown>
    clearActivity(pid?: number): Promise<unknown>
    request(cmd: string, args?: Record<string, unknown>): Promise<unknown>
    destroy(): Promise<void>
  }
  export function register(id: string): boolean
}
