function getAdMediaUrl(adOrUrl, versionOverride = null) {
  const baseUrl = typeof adOrUrl === 'string' ? adOrUrl : adOrUrl.url;
  const version = versionOverride || (typeof adOrUrl === 'object' ? adOrUrl.version : null);

  if (!version) return baseUrl;

  const separator = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${separator}v=${encodeURIComponent(version)}`;
}

class AdRotator {
  constructor(containerId, defaultDuration = 20000) {
    this.container = document.getElementById(containerId);
    this.defaultDuration = defaultDuration;
    this.ads = [];
    this.currentIndex = 0;
    this.timeoutId = null;
    this.preloadedMedia = null;
    this.adStartTime = null;
    this.progressFill = document.getElementById('ad-progress-fill');
    this.readyMedia = new Map();
  }

  async loadAds() {
    try {
      const response = await fetch('/api/ads', { cache: 'no-store' });
      if (!response.ok) throw new Error(`Ads request failed with status ${response.status}`);
      const data = await response.json();

      if (data.rotating && data.rotating.length > 0) {
        const nextAds = data.rotating;
        const changedAds = this.ads.length === 0
          ? []
          : nextAds.filter(nextAd => {
              const currentAd = this.ads.find(ad => (ad.url || ad) === (nextAd.url || nextAd));
              return !currentAd || getAdMediaUrl(currentAd) !== getAdMediaUrl(nextAd);
            });

        if (changedAds.length > 0) {
          console.log(`Downloading ${changedAds.length} changed rotating ad(s) in the background...`);
          const downloads = await Promise.all(changedAds.map(ad => this.prepareUpdatedAd(ad)));

          if (downloads.some(success => !success)) {
            console.warn('Keeping the current rotating ads because an updated file is not ready');
            return;
          }
        }

        this.ads = nextAds;
        const activeUrls = new Set(this.ads.map(ad => getAdMediaUrl(ad)));
        for (const url of this.readyMedia.keys()) {
          if (!activeUrls.has(url)) this.readyMedia.delete(url);
        }

        console.log(`📦 Loaded ${this.ads.length} rotating ads with custom durations:`);
        this.ads.forEach((ad, i) => {
          const duration = ad.duration || this.defaultDuration;
          console.log(`  ${i + 1}. ${ad.url.split('/').pop()} → ${duration / 1000}s`);
        });

        // Only restart if not already running or if ads changed
        if (!this.timeoutId) {
          this.startRotation();
        }
      } else {
        console.warn('No rotating ads found');
      }
    } catch (error) {
      console.error('Error loading ads:', error);
    }
  }

  prepareUpdatedAd(ad) {
    const mediaUrl = getAdMediaUrl(ad);
    const baseUrl = ad.url || ad;
    const isVideo = baseUrl.toLowerCase().endsWith('.mp4');

    if (this.readyMedia.has(mediaUrl)) return Promise.resolve(true);

    return new Promise(resolve => {
      const media = isVideo ? document.createElement('video') : new Image();
      let settled = false;

      const finish = success => {
        if (settled) return;
        settled = true;
        media.onload = null;
        media.onerror = null;
        media.oncanplaythrough = null;

        if (success) this.readyMedia.set(mediaUrl, media);
        resolve(success);
      };

      media.onerror = () => finish(false);

      if (isVideo) {
        media.preload = 'auto';
        media.muted = true;
        media.oncanplaythrough = () => finish(true);
        media.src = mediaUrl;
        media.load();
      } else {
        media.onload = () => finish(true);
        media.src = mediaUrl;
      }
    });
  }

  startRotation() {
    if (this.ads.length === 0) {
      console.warn('No ads to rotate');
      return;
    }

    // Show first ad immediately
    this.showAd(0);
  }

  showAd(index) {
    if (index >= this.ads.length) return;

    // Log actual duration of previous ad
    if (this.adStartTime !== null) {
      const actualDuration = Date.now() - this.adStartTime;
      console.log(`⏱️  Previous ad was shown for ${(actualDuration / 1000).toFixed(1)}s`);
    }

    const ad = this.ads[index];
    const baseUrl = ad.url || ad; // Support both object and string format
    const adUrl = getAdMediaUrl(ad);
    const duration = ad.duration || this.defaultDuration;
    const isVideo = baseUrl.toLowerCase().endsWith('.mp4');
    const fileName = baseUrl.split('/').pop();

    this.adStartTime = Date.now();
    const expectedEndTime = new Date(this.adStartTime + duration);

    console.log(`\n🎬 Showing ad ${index + 1}/${this.ads.length}: ${fileName}`);
    console.log(`   Expected duration: ${duration / 1000}s`);
    console.log(`   Started at: ${new Date(this.adStartTime).toLocaleTimeString('da-DK')}`);
    console.log(`   Will end at: ${expectedEndTime.toLocaleTimeString('da-DK')}`);

    // Preload next ad
    const nextIndex = (index + 1) % this.ads.length;
    const preloadDelay = Math.max(duration - 5000, 1000); // Preload 5s before or at least 1s
    setTimeout(() => this.preloadNext(nextIndex), preloadDelay);

    // Schedule next ad transition
    this.timeoutId = setTimeout(() => {
      this.currentIndex = (this.currentIndex + 1) % this.ads.length;
      this.showAd(this.currentIndex);
    }, duration);

    // Reset and start progress bar animation
    this.startProgressBar(duration);

    // Fade out current content
    this.container.style.opacity = '0';

    setTimeout(() => {
      // Clean up old content
      this.clearContainer();

      // Create new content
      if (isVideo) {
        const video = this.readyMedia.get(adUrl) || document.createElement('video');
        this.readyMedia.delete(adUrl);
        if (!video.src) video.src = adUrl;
        video.autoplay = true;
        video.muted = true;
        video.loop = false;
        video.playsInline = true;
        video.style.width = '100%';

        // Handle video errors
        video.onerror = () => {
          console.error(`Failed to load video: ${adUrl}`);
          this.showNextAd();
        };

        this.container.appendChild(video);
        video.play().catch(error => console.warn(`Could not autoplay video: ${error.message}`));
      } else {
        const img = this.readyMedia.get(adUrl) || document.createElement('img');
        this.readyMedia.delete(adUrl);
        if (!img.src) img.src = adUrl;
        img.style.width = '100%';

        // Handle image errors
        img.onerror = () => {
          console.error(`Failed to load image: ${adUrl}`);
          this.showNextAd();
        };

        this.container.appendChild(img);
      }

      // Fade in new content
      setTimeout(() => {
        this.container.style.opacity = '1';
      }, 50);
    }, 500);
  }

  showNextAd() {
    // Skip to next ad if current one fails
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
    this.currentIndex = (this.currentIndex + 1) % this.ads.length;
    this.showAd(this.currentIndex);
  }

  preloadNext(index) {
    if (index >= this.ads.length) return;

    const ad = this.ads[index];
    const baseUrl = ad.url || ad; // Support both object and string format
    const nextAdUrl = getAdMediaUrl(ad);
    const isVideo = baseUrl.toLowerCase().endsWith('.mp4');

    if (this.readyMedia.has(nextAdUrl)) return;

    // Clean up previous preloaded media
    if (this.preloadedMedia) {
      if (this.preloadedMedia.tagName === 'VIDEO') {
        this.preloadedMedia.src = '';
        this.preloadedMedia.load();
      }
      this.preloadedMedia = null;
    }

    // Preload next media
    if (isVideo) {
      this.preloadedMedia = document.createElement('video');
      this.preloadedMedia.src = nextAdUrl;
      this.preloadedMedia.load();
    } else {
      this.preloadedMedia = new Image();
      this.preloadedMedia.src = nextAdUrl;
    }
  }

  clearContainer() {
    // Clean up video elements properly to free memory
    const videos = this.container.querySelectorAll('video');
    videos.forEach(video => {
      video.pause();
      video.src = '';
      video.load();
    });

    // Clear all content
    this.container.innerHTML = '';
  }

  startProgressBar(duration) {
    // Reset progress bar
    this.progressFill.style.transition = 'none';
    this.progressFill.style.width = '0%';

    // Force reflow to ensure the reset takes effect
    this.progressFill.offsetHeight;

    // Start animation
    this.progressFill.style.transition = `width ${duration}ms linear`;
    this.progressFill.style.width = '100%';
  }

  stopRotation() {
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
      this.clearContainer();
      console.log('Stopped ad rotation');
    }
  }
}
