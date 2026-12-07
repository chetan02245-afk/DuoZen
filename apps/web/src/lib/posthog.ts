import posthog from 'posthog-js';

let initialized = false;

export function initAnalytics(): void {
  if (initialized) return;
  const key = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
  const host = (import.meta.env.VITE_POSTHOG_HOST as string | undefined) ?? 'https://analytics.duozen.com';
  if (!key) return;

  posthog.init(key, {
    api_host: host,
    autocapture: false,
    capture_pageview: true,
    mask_all_text: true,
    mask_all_element_attributes: true,
  });
  initialized = true;
}

export function trackClientEvent(
  event: string,
  properties?: Record<string, string | number | boolean>
): void {
  if (!initialized) return;
  posthog.capture(event, properties);
}
