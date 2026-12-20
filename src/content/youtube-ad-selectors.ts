const YOUTUBE_AD_SELECTORS = [
  "ytd-ad-slot-renderer",
  "ytd-display-ad-renderer",
  "ytd-promoted-sparkles-web-renderer",
  "ytd-promoted-video-renderer",
  "ytd-in-feed-ad-layout-renderer",
  "ytd-action-companion-ad-renderer",
  "ytd-companion-slot-renderer",
  "#player-ads",
  ".ytp-ad-overlay-container",
  ".ytp-ad-text-overlay",
  ".ytp-ad-image-overlay",
  ".ytp-ad-player-overlay",
];

export function isYoutubeHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "youtube.com" || host.endsWith(".youtube.com");
}

export function youtubeAdSelectors(hostname: string): string[] {
  return isYoutubeHostname(hostname) ? YOUTUBE_AD_SELECTORS : [];
}
