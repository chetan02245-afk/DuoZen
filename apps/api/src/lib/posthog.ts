import { PostHog } from 'posthog-node';
import { env } from '../config/env.js';

const client = env.POSTHOG_API_KEY
  ? new PostHog(env.POSTHOG_API_KEY, {
      host: env.POSTHOG_HOST,
      flushAt: 20,
      flushInterval: 10000,
    })
  : null;

/**
 * Self-hosted PostHog telemetry.
 * Privacy invariant: NEVER send private answers, plaintext emails, or message content.
 */
export function trackEvent(params: {
  distinctId: string;
  event:
    | 'user_registered'
    | 'invite_generated'
    | 'invite_accepted'
    | 'game_started'
    | 'game_completed'
    | 'session_recovered'
    | 'daily_drop_submitted'
    | 'duo_blocked';
  properties?: Record<string, string | number | boolean>;
}): void {
  if (!client) return;
  client.capture({
    distinctId: params.distinctId,
    event: params.event,
    properties: params.properties,
  });
}

export async function shutdownAnalytics(): Promise<void> {
  if (client) {
    await client.shutdown();
  }
}
