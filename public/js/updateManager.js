class UpdateManager {
  constructor(calendarRenderer, adRotator) {
    this.calendarRenderer = calendarRenderer;
    this.adRotator = adRotator;
    this.updateInterval = 10 * 60 * 1000; // 10 minutes in milliseconds
    this.intervalId = null;
    this.isUpdating = false;
  }

  start() {
    console.log('Starting update manager...');

    // Initial load
    this.update();

    // Schedule updates every 10 minutes
    this.intervalId = setInterval(() => {
      this.update();
    }, this.updateInterval);

    console.log(`Update manager started (updates every ${this.updateInterval / 1000 / 60} minutes)`);
  }

  async update() {
    if (this.isUpdating) {
      console.log('Previous content update is still running; skipping this cycle');
      return;
    }

    this.isUpdating = true;
    const timestamp = new Date().toLocaleString('da-DK');
    console.log(`[${timestamp}] Updating content...`);

    try {
      // Update calendar and ads in parallel
      await Promise.all([
        this.updateCalendar(),
        this.updateAds(),
        this.updateStaticAds()
      ]);

      console.log(`[${timestamp}] Update complete`);
    } catch (error) {
      console.error(`[${timestamp}] Update failed:`, error);
      // Continue with cached content, will retry in 10 minutes
    } finally {
      this.isUpdating = false;
    }
  }

  async updateCalendar() {
    try {
      await this.calendarRenderer.loadEvents();
    } catch (error) {
      console.error('Failed to update calendar:', error);
    }
  }

  async updateAds() {
    try {
      await this.adRotator.loadAds();
      // Ad rotation continues seamlessly with new ad list
    } catch (error) {
      console.error('Failed to update ads:', error);
    }
  }

  async updateStaticAds() {
    try {
      const response = await fetch('/api/ads', { cache: 'no-store' });
      if (!response.ok) throw new Error(`Ads request failed with status ${response.status}`);
      const data = await response.json();

      if (data.static && data.static.length > 0) {
        // New API responses preserve numbered slots. The fallback keeps this
        // client compatible with an older server during deployment.
        const slots = data.staticSlots || data.static.map((url, index) => ({
          slot: index + 1,
          url,
          version: data.staticVersions ? data.staticVersions[url] : null
        }));
        const changes = slots
          .filter(Boolean)
          .map(ad => {
            const img = document.getElementById(`static-ad-${ad.slot}`);
            const mediaUrl = getAdMediaUrl(ad);
            return { ad, img, mediaUrl };
          })
          .filter(change => change.img && !change.img.hidden && change.img.dataset.mediaUrl !== change.mediaUrl);

        if (changes.length === 0) {
          console.log('Static ads are unchanged');
          return;
        }

        const downloads = await Promise.all(
          changes.map(change => this.downloadStaticImage(change.mediaUrl))
        );

        if (downloads.some(success => !success)) {
          console.warn('Keeping the current static ads because an updated image is not ready');
          return;
        }

        // Activate the complete set together. This avoids temporary duplicates
        // when two numbered files have exchanged positions.
        changes.forEach(({ img, mediaUrl }) => {
          img.src = mediaUrl;
          img.dataset.mediaUrl = mediaUrl;
        });
        console.log(`Updated ${changes.length} changed static ad(s)`);
      }
    } catch (error) {
      console.error('Failed to update static ads:', error);
    }
  }

  downloadStaticImage(url) {
    return new Promise(resolve => {
      const image = new Image();
      image.onload = () => resolve(true);
      image.onerror = () => resolve(false);
      image.src = url;
    });
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      console.log('Update manager stopped');
    }
  }
}
