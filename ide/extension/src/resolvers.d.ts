// A parte do VS Code que liga a janela a um servidor. Ela ainda é uma proposta, então não vem no @types/vscode.

declare module "vscode" {
  export interface ManagedMessagePassing {
    onDidReceiveMessage: Event<Uint8Array>;
    onDidClose: Event<Error | undefined>;
    onDidEnd: Event<void>;
    send: (data: Uint8Array) => void;
    end: () => void;
    drain?: () => Thenable<void>;
  }

  export class ManagedResolvedAuthority {
    constructor(makeConnection: () => Thenable<ManagedMessagePassing>, connectionToken?: string);
  }

  export class RemoteAuthorityResolverError extends Error {
    static NotAvailable(message?: string, handled?: boolean): RemoteAuthorityResolverError;
    static TemporarilyNotAvailable(message?: string): RemoteAuthorityResolverError;
  }

  export interface RemoteAuthorityResolver {
    resolve(authority: string, context: { resolveAttempt: number }): Thenable<ManagedResolvedAuthority>;
  }

  export interface ResourceLabelFormatter {
    scheme: string;
    authority?: string;
    formatting: { label: string; separator: "/" | "\\" | ""; tildify?: boolean; normalizeDriveLetter?: boolean; workspaceSuffix?: string };
  }

  export namespace workspace {
    export function registerRemoteAuthorityResolver(prefix: string, resolver: RemoteAuthorityResolver): Disposable;
    export function registerResourceLabelFormatter(formatter: ResourceLabelFormatter): Disposable;
  }
}

export {};
