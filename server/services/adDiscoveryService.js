const axios = require('axios');
const crypto = require('crypto');
const NodeCache = require('node-cache');
const config = require('../config/config');

// Initialize cache with 10-minute TTL
const cache = new NodeCache({ stdTTL: config.cache.adDiscoveryTTL / 1000 });

class AdDiscoveryService {
  constructor() {
    this.baseUrl = config.adServer.url;
    this.cache = cache;
    this.discoveryPromise = null;
  }

  async getFileMetadata(url) {
    try {
      const response = await axios.head(url, {
        timeout: 5000,
        headers: { 'Cache-Control': 'no-cache' }
      });
      const validators = [
        response.headers.etag,
        response.headers['last-modified'],
        response.headers['content-md5'],
        response.headers['content-length']
      ].filter(Boolean);

      return {
        exists: response.status === 200,
        version: validators.length > 0
          ? crypto.createHash('sha256').update(validators.join('|')).digest('hex').slice(0, 16)
          : null
      };
    } catch (error) {
      return { exists: false, version: null };
    }
  }

  async fetchAdDurations() {
    try {
      const propertiesUrl = `${this.baseUrl}/ad-durations.txt`;
      console.log(`Fetching ad durations from: ${propertiesUrl}`);

      const response = await axios.get(propertiesUrl, {
        timeout: 5000,
        headers: { 'Cache-Control': 'no-cache' }
      });
      const durations = {};
      let parsedCount = 0;

      // Parse properties file
      const lines = response.data.split('\n');
      lines.forEach(line => {
        line = line.trim();
        if (!line || line.startsWith('#')) return; // Skip empty lines and comments

        const match = line.match(/^(\d+):\s*(\d+)s?$/i);
        if (match) {
          const adNumber = match[1].padStart(3, '0'); // Normalize to 001, 002, etc.
          const seconds = parseInt(match[2], 10);
          durations[adNumber] = seconds * 1000; // Convert to milliseconds
          parsedCount++;
          console.log(`  → Ad ${adNumber}: ${seconds}s`);
        }
      });

      console.log(`✓ Successfully loaded ad-durations.txt with ${parsedCount} custom durations:`, durations);
      return durations;
    } catch (error) {
      if (error.response && error.response.status === 404) {
        console.log('⚠ ad-durations.txt not found on server - using default 20s for all ads');
      } else {
        console.log(`⚠ Error loading ad-durations.txt: ${error.message} - using default 20s for all ads`);
      }
      return {};
    }
  }

  async discoverRotatingAds() {
    const rotatingAds = [];
    let consecutiveFailures = 0;
    const maxConsecutiveFailures = 3;

    for (let i = 1; i <= config.adServer.maxRotatingAds; i++) {
      const number = String(i).padStart(3, '0'); // Format: 001, 002, etc.
      let found = false;

      // Try each extension
      for (const ext of config.adServer.extensions) {
        const filename = `${config.adServer.rotatingPrefix}${number}${ext}`;
        const url = `${this.baseUrl}/${filename}`;

        const metadata = await this.getFileMetadata(url);

        if (metadata.exists) {
          rotatingAds.push({ url, number, version: metadata.version });
          found = true;
          consecutiveFailures = 0;
          console.log(`Found rotating ad: ${filename}`);
          break; // Found this number, move to next
        }
      }

      if (!found) {
        consecutiveFailures++;
        if (consecutiveFailures >= maxConsecutiveFailures) {
          console.log(`Stopped rotating ad discovery after ${consecutiveFailures} consecutive failures`);
          break;
        }
      }
    }

    return rotatingAds;
  }

  async discoverStaticAds() {
    const staticAds = [];

    for (let i = 1; i <= config.adServer.staticCount; i++) {
      let found = false;

      // Try each extension
      for (const ext of config.adServer.extensions) {
        const filename = `${config.adServer.staticPrefix}${i}${ext}`;
        const url = `${this.baseUrl}/${filename}`;

        const metadata = await this.getFileMetadata(url);

        if (metadata.exists) {
          staticAds.push({ slot: i, url, version: metadata.version });
          found = true;
          console.log(`Found static ad: ${filename}`);
          break; // Found this number, move to next
        }
      }

      if (!found) {
        console.log(`Static ad ${i} not found, will use placeholder`);
      }
    }

    return staticAds;
  }

  async discoverAds() {
    // Check cache first
    const cachedData = cache.get('discovered_ads');
    if (cachedData) {
      console.log('Returning cached ad discovery data');
      return cachedData;
    }

    // Several browser components request /api/ads together. Share one remote
    // metadata scan instead of issuing duplicate HEAD requests.
    if (this.discoveryPromise) {
      console.log('Waiting for ad discovery already in progress');
      return this.discoveryPromise;
    }

    this.discoveryPromise = this.discoverFreshAds();

    try {
      return await this.discoveryPromise;
    } finally {
      this.discoveryPromise = null;
    }
  }

  async discoverFreshAds() {
    console.log('Discovering ads from server...');

    try {
      const [rotatingAdsData, staticAdsData, durations] = await Promise.all([
        this.discoverRotatingAds(),
        this.discoverStaticAds(),
        this.fetchAdDurations()
      ]);

      // Map rotating ads with their durations
      const rotating = rotatingAdsData.map(ad => ({
        url: ad.url,
        version: ad.version,
        duration: durations[ad.number] || 20000 // Default 20 seconds
      }));

      // Keep the existing static URL array for clients that are already open,
      // and provide versions separately for updated clients.
      const staticAds = staticAdsData.map(ad => ad.url);
      const staticVersions = Object.fromEntries(
        staticAdsData.map(ad => [ad.url, ad.version])
      );
      const staticSlots = Array.from(
        { length: config.adServer.staticCount },
        (_, index) => {
          const ad = staticAdsData.find(candidate => candidate.slot === index + 1);
          return ad || null;
        }
      );

      const result = {
        rotating,
        static: staticAds,
        staticVersions,
        staticSlots,
        lastDiscovered: new Date().toISOString()
      };

      // Cache the result
      cache.set('discovered_ads', result);
      console.log(`Discovered ${rotating.length} rotating ads and ${staticAds.length} static ads`);

      return result;
    } catch (error) {
      console.error('Error discovering ads:', error.message);

      // Fallback to cached data even if expired
      const cachedData = cache.get('discovered_ads');
      if (cachedData) {
        console.log('Returning expired cached ad data due to error');
        return cachedData;
      }

      return {
        rotating: [],
        static: [],
        staticVersions: {},
        staticSlots: [],
        lastDiscovered: new Date().toISOString()
      };
    }
  }
}

module.exports = new AdDiscoveryService();
