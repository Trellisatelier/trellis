import type { AgentInfo, Allowance, Choice, Provider } from '../shared/types.ts';
import { Plain } from '../shared/types.ts';
import type { Account, Traffic } from './process.ts';

/** The engine knows only this. Everything about one provider stays in that provider's file. */
export type Job = { /** Told now and then how much went back and forth. */ traffic?: (t: Traffic) => void; /** Its program could not get through and tries again by itself. Told with the reason it gives, and with nothing once it got through. */ trouble?: (why: string) => void; usage?: (reported: unknown) => void; choice: Choice; prompt: string; signal: AbortSignal; note: (what: string) => void; /** What this is for, such as "writing Report". */ doing?: string };

export type Agent = {
  /** Effective model for this attempt, including a replacement after an outage. */
  current?(): Choice;
  info(): Promise<AgentInfo>;
  /** Why it may not be used now, for example because the person disconnected it. */
  off?(): string | undefined;
  /** What is left of the person's allowance, as the program itself reports it. Optional, because nothing depends on it. */
  allowance?(): Promise<Allowance>;
  /** False if it cannot search the web. */
  web?: boolean;
  /** Whether the installed program can be held to its limits. */
  limits(): Promise<boolean>;
  /** Answers in a fixed form from the text it is given. It has no tools and cannot open files. With web, it can search the web and nothing else. */
  ask(job: Job & { schema: object; web?: boolean; /** Pictures (PNG) to look at, in this order. Only for one that sees. */ pictures?: Buffer[] }): Promise<unknown>;
  /** It can look at pictures. */
  sees?: boolean;
  /** Works on files inside one folder and nowhere else. Only for a provider that can be held to that. */
  work?(job: Job & { folder: string }): Promise<void>;
};
export type Agents = Partial<Record<Provider, Agent>>;
/** The agent of a step or a conversation. It may have been disconnected since it was chosen. */
export function agentOf(all: Agents, { provider, name }: { provider: Provider; name: string }): Agent {
  const a = Object.hasOwn(all, provider) ? all[provider] : undefined; if (!a) throw new Plain(`${name} is no longer connected. Connect it under Settings, Agents and models, or choose another model.`); return a;
}

/** Signing in and out, always by the program itself. The engine never sees this. */
export type SignIn = {
  /** Who is signed in, or null. */
  who(account?: Account): Promise<string | null>;
  /** Runs the program's own sign-in. page gives its address, whether the program opens it itself, and a way to hand over a code. */
  signIn(account: Account, signal: AbortSignal, page: (url: string, opensItself: boolean, code?: (text: string) => void) => void): Promise<void>;
  signOut(account: Account): Promise<void>;
};

export const left = (used: number) => Math.max(0, Math.min(100, Math.round(100 - used)));

/** A form in which every field must be answered. Both providers accept this shape. */
export const form = (properties: Record<string, object>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
