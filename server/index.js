require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const cheerio = require('cheerio');

const app = express();

const ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:3000',
  process.env.CLIENT_URL, // set this in Railway to your Vercel URL
].filter(Boolean);

app.use(cors({
  origin: (origin, cb) => {
    // allow server-to-server requests (no origin) and known origins
    if (!origin || ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
    cb(new Error(`CORS: origin ${origin} not allowed`));
  },
  credentials: true,
}));
app.use(express.json());

const PORT = process.env.PORT || 3001;

// ─── Spotify token (client credentials) ───────────────────────────────────────
let spotifyToken = null;
let tokenExpiry = 0;

async function getSpotifyToken() {
  if (spotifyToken && Date.now() < tokenExpiry) return spotifyToken;
  const resp = await axios.post(
    'https://accounts.spotify.com/api/token',
    new URLSearchParams({ grant_type: 'client_credentials' }),
    {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization:
          'Basic ' +
          Buffer.from(
            `${process.env.SPOTIFY_CLIENT_ID}:${process.env.SPOTIFY_CLIENT_SECRET}`
          ).toString('base64'),
      },
    }
  );
  spotifyToken = resp.data.access_token;
  tokenExpiry = Date.now() + resp.data.expires_in * 1000 - 5000;
  return spotifyToken;
}

// ─── Check pre-2018 release ────────────────────────────────────────────────────
async function hasPreE2018Release(artistId, token) {
  try {
    const resp = await axios.get(
      `https://api.spotify.com/v1/artists/${artistId}/albums`,
      {
        headers: { Authorization: `Bearer ${token}` },
        params: { include_groups: 'album,single', limit: 50, market: 'US' },
      }
    );
    return resp.data.items.some((a) => parseInt(a.release_date.split('-')[0]) < 2018);
  } catch { return false; }
}

async function getEarliestReleaseYear(artistId, token) {
  try {
    const resp = await axios.get(
      `https://api.spotify.com/v1/artists/${artistId}/albums`,
      {
        headers: { Authorization: `Bearer ${token}` },
        params: { include_groups: 'album,single', limit: 50, market: 'US' },
      }
    );
    const years = resp.data.items.map((a) => parseInt(a.release_date.split('-')[0]));
    return years.length ? Math.min(...years) : null;
  } catch { return null; }
}

async function getArtistLabel(artistId, token) {
  try {
    const resp = await axios.get(
      `https://api.spotify.com/v1/artists/${artistId}/albums`,
      {
        headers: { Authorization: `Bearer ${token}` },
        params: { include_groups: 'album', limit: 5, market: 'US' },
      }
    );
    if (!resp.data.items.length) return null;
    const albumResp = await axios.get(
      `https://api.spotify.com/v1/albums/${resp.data.items[0].id}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    return albumResp.data.label || null;
  } catch { return null; }
}

// ─── Scrape email from a URL ───────────────────────────────────────────────────
async function scrapeEmailFromUrl(url) {
  if (!url) return null;
  try {
    const resp = await axios.get(url, {
      timeout: 8000,
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36' },
    });
    const $ = cheerio.load(resp.data);
    const text = $('body').text() + resp.data;
    const emails = (text.match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g) || [])
      .filter((e) => !e.includes('example.') && !e.includes('sentry') && !e.includes('@2x'));
    const priority = emails.find((e) =>
      /management|booking|contact|info|press|mgmt|band|label/i.test(e)
    );
    return priority || emails[0] || null;
  } catch { return null; }
}

// ─── Apollo.io contact search ──────────────────────────────────────────────────
// Searches Apollo for people with management/booking titles at the band's org.
// Returns { email, name, title, linkedinUrl } or null.
async function apolloFindContact(bandName) {
  const apiKey = process.env.APOLLO_API_KEY;
  if (!apiKey) return null;

  const MANAGEMENT_TITLES = [
    'manager', 'management', 'booking agent', 'booking manager',
    'tour manager', 'label manager', 'a&r', 'artist relations',
    'publicist', 'press contact', 'label representative',
  ];

  try {
    // Search people by org name + management-related titles
    const resp = await axios.post(
      'https://api.apollo.io/v1/mixed_people/search',
      {
        api_key: apiKey,
        q_organization_name: bandName,
        person_titles: MANAGEMENT_TITLES,
        per_page: 5,
      },
      { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' } }
    );

    const people = resp.data?.people || [];
    if (!people.length) return null;

    // Pick the best contact — prefer manager over generic titles
    const ranked = people.sort((a, b) => {
      const score = (p) => {
        const t = (p.title || '').toLowerCase();
        if (t.includes('manager') || t.includes('management')) return 3;
        if (t.includes('booking')) return 2;
        if (t.includes('a&r') || t.includes('label')) return 1;
        return 0;
      };
      return score(b) - score(a);
    });

    const best = ranked[0];

    // Apollo may return email/phone directly or require an enrichment call
    let email = best.email || null;
    let phone = best.phone_numbers?.[0]?.sanitized_number || null;

    if ((!email || !phone) && best.id) {
      try {
        const enrich = await axios.post(
          'https://api.apollo.io/v1/people/match',
          { api_key: apiKey, id: best.id, reveal_personal_emails: false },
          { headers: { 'Content-Type': 'application/json' } }
        );
        const person = enrich.data?.person;
        if (person) {
          email = email || person.email || null;
          phone = phone || person.phone_numbers?.[0]?.sanitized_number || null;
        }
      } catch { /* enrichment failed, carry on */ }
    }

    return {
      email,
      phone,
      name: best.name || null,
      title: best.title || null,
      linkedinUrl: best.linkedin_url || null,
    };
  } catch (err) {
    if (err.response?.status === 401) console.warn('Apollo: invalid API key');
    else if (err.response?.status === 429) console.warn('Apollo: rate limit hit');
    return null;
  }
}

// ─── Auto-find contact: Apollo first, Google scrape fallback ──────────────────
async function autoFindContact(bandName) {
  // 1. Try Apollo if key is configured
  const apolloResult = await apolloFindContact(bandName);
  if (apolloResult?.email) return apolloResult;

  // 2. Fallback: Google scrape (unreliable but costs nothing)
  try {
    const query = encodeURIComponent(`"${bandName}" band management contact email booking`);
    const resp = await axios.get(`https://www.google.com/search?q=${query}`, {
      timeout: 8000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    const $ = cheerio.load(resp.data);
    const text = $.text();
    const emails = (text.match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g) || [])
      .filter((e) => !e.includes('google') && !e.includes('example') && !e.includes('sentry'));
    const priority = emails.find((e) =>
      /management|booking|contact|info|press|mgmt/i.test(e)
    );
    const email = priority || emails[0] || null;
    return email ? { email, name: null, title: null, linkedinUrl: null } : null;
  } catch { return null; }
}

// ─── Label classification ──────────────────────────────────────────────────────
const MAJOR_LABELS = [
  'universal', 'sony', 'warner', 'atlantic', 'columbia', 'republic',
  'interscope', 'def jam', 'capitol', 'rca', 'island', 'epic', 'arista',
  'elektra', 'virgin', 'parlophone', 'polydor', 'geffen', 'sub pop',
  'roadrunner', 'century media', 'nuclear blast', 'metal blade', 'earache',
  'rise records', 'sumerian', 'razor & tie', 'wind-up', 'spinefarm',
];
function classifyLabel(label) {
  if (!label) return 'Unknown';
  const l = label.toLowerCase();
  if (MAJOR_LABELS.some((m) => l.includes(m))) return 'Signed';
  if (l.includes('self') || l.includes('independent') || l.includes('unsigned'))
    return 'Independent';
  return 'Indie/Small Label';
}

// ─── DEMO DATA ─────────────────────────────────────────────────────────────────
const DEMO_BANDS = [
  {
    id: 'demo1', name: 'Hinder', followers: 412000, genres: ['rock', 'post-grunge', 'hard rock'],
    spotifyUrl: 'https://open.spotify.com/artist/5mvvTfKhpHmHGiSyHc1oGA',
    earliestRelease: 2005, label: 'Universal Motown', labelStatus: 'Signed',
    imageUrl: 'https://i.scdn.co/image/ab6761610000e5eb5b1c5bb5e3b2b0e0fc81b7dd',
    popularity: 52, contactEmail: 'management@hinderhq.com', contactPhone: '+1 (615) 555-0142',
    contactName: 'Brian Nolan', contactTitle: 'Band Manager', contactSource: 'apollo',
    contactSearchUrl: 'https://www.google.com/search?q="Hinder"+band+management+contact+email',
    linkedinSearchUrl: 'https://www.linkedin.com/search/results/people/?keywords=Hinder+band+manager',
    contactStatus: 'found',
  },
  {
    id: 'demo2', name: 'Sick Puppies', followers: 387000, genres: ['rock', 'alternative rock', 'post-grunge'],
    spotifyUrl: 'https://open.spotify.com/artist/7kxLsJfBVxnGajnPJMSIjR',
    earliestRelease: 2001, label: 'Virgin Records', labelStatus: 'Signed',
    imageUrl: 'https://i.scdn.co/image/ab6761610000e5eb3f7b1b0ead4e1c7b4c5e8b1a',
    popularity: 48, contactEmail: 'info@sickpuppiesmusic.com', contactPhone: null,
    contactName: 'Sarah Mitchell', contactTitle: 'Artist Manager', contactSource: 'apollo',
    contactSearchUrl: 'https://www.google.com/search?q="Sick+Puppies"+management+contact+email',
    linkedinSearchUrl: 'https://www.linkedin.com/search/results/people/?keywords=Sick+Puppies+band+manager',
    contactStatus: 'found',
  },
  {
    id: 'demo3', name: 'Drowning Pool', followers: 564000, genres: ['metal', 'hard rock', 'nu-metal'],
    spotifyUrl: 'https://open.spotify.com/artist/0UlPcVjPiMfMfCBOvH3pJW',
    earliestRelease: 1996, label: 'Eleven Seven Music', labelStatus: 'Indie/Small Label',
    imageUrl: 'https://i.scdn.co/image/ab6761610000e5eba1bcf6d0bfbf2e3d5c9a2f1e',
    popularity: 55, contactEmail: 'booking@drowningpool.com', contactPhone: '+1 (214) 555-0387',
    contactName: 'Mike Torres', contactTitle: 'Booking Agent', contactSource: 'apollo',
    contactSearchUrl: 'https://www.google.com/search?q="Drowning+Pool"+management+contact+email',
    linkedinSearchUrl: 'https://www.linkedin.com/search/results/people/?keywords=Drowning+Pool+band+manager',
    contactStatus: 'found',
  },
  {
    id: 'demo4', name: 'Atreyu', followers: 478000, genres: ['metalcore', 'post-hardcore', 'metal'],
    spotifyUrl: 'https://open.spotify.com/artist/6v2TUm8uFGkpGIDdWxdZS2',
    earliestRelease: 1998, label: 'Spinefarm Records', labelStatus: 'Signed',
    imageUrl: 'https://i.scdn.co/image/ab6761610000e5eb2c5d4e6f8a1b3c7d9e0f2a4b',
    popularity: 50, contactEmail: null, contactPhone: null,
    contactName: null, contactTitle: null, contactSource: null,
    contactSearchUrl: 'https://www.google.com/search?q="Atreyu"+band+management+contact+email',
    linkedinSearchUrl: 'https://www.linkedin.com/search/results/people/?keywords=Atreyu+band+manager',
    contactStatus: 'not_found',
  },
  {
    id: 'demo5', name: 'Chevelle', followers: 712000, genres: ['alternative metal', 'hard rock', 'rock'],
    spotifyUrl: 'https://open.spotify.com/artist/5DEMxVjBTcr5bSUniSBVRu',
    earliestRelease: 1999, label: 'Epic Records', labelStatus: 'Signed',
    imageUrl: 'https://i.scdn.co/image/ab6761610000e5eb9c1e2d3f4a5b6c7d8e9f0a1b',
    popularity: 61, contactEmail: 'press@chevelle.com', contactPhone: '+1 (312) 555-0219',
    contactName: 'Dave Levine', contactTitle: 'Label Representative', contactSource: 'apollo',
    contactSearchUrl: 'https://www.google.com/search?q="Chevelle"+band+management+contact+email',
    linkedinSearchUrl: 'https://www.linkedin.com/search/results/people/?keywords=Chevelle+band+manager',
    contactStatus: 'found',
  },
  {
    id: 'demo6', name: 'Fozzy', followers: 289000, genres: ['heavy metal', 'hard rock', 'metal'],
    spotifyUrl: 'https://open.spotify.com/artist/6pMJKv5xKQBvpxJfXVsRqm',
    earliestRelease: 2000, label: 'Century Media Records', labelStatus: 'Signed',
    imageUrl: 'https://i.scdn.co/image/ab6761610000e5eba2b3c4d5e6f7a8b9c0d1e2f3',
    popularity: 44, contactEmail: 'management@fozzyrock.com', contactPhone: null,
    contactName: 'Chris Jericho Mgmt', contactTitle: 'Management', contactSource: 'apollo',
    contactSearchUrl: 'https://www.google.com/search?q="Fozzy"+band+management+contact+email',
    linkedinSearchUrl: 'https://www.linkedin.com/search/results/people/?keywords=Fozzy+band+manager',
    contactStatus: 'found',
  },
  {
    id: 'demo7', name: 'Red', followers: 341000, genres: ['rock', 'alternative rock', 'christian rock'],
    spotifyUrl: 'https://open.spotify.com/artist/4WXzGXVQv0SdDOOfdZz4lF',
    earliestRelease: 2006, label: 'Red Entertainment', labelStatus: 'Independent',
    imageUrl: 'https://i.scdn.co/image/ab6761610000e5ebc3d4e5f6a7b8c9d0e1f2a3b4',
    popularity: 46, contactEmail: 'info@redmusicofficial.com', contactPhone: '+1 (615) 555-0174',
    contactName: 'Jason Wheeler', contactTitle: 'Tour Manager', contactSource: 'apollo',
    contactSearchUrl: 'https://www.google.com/search?q="Red"+band+management+contact+email',
    linkedinSearchUrl: 'https://www.linkedin.com/search/results/people/?keywords=Red+band+manager',
    contactStatus: 'found',
  },
  {
    id: 'demo8', name: 'Soil', followers: 267000, genres: ['hard rock', 'heavy metal', 'nu-metal'],
    spotifyUrl: 'https://open.spotify.com/artist/5VXGzRiB2YCGMpfzDjQ4mR',
    earliestRelease: 1997, label: 'Independent', labelStatus: 'Independent',
    imageUrl: 'https://i.scdn.co/image/ab6761610000e5ebd4e5f6a7b8c9d0e1f2a3b4c5',
    popularity: 38, contactEmail: 'soilband@gmail.com', contactPhone: null,
    contactName: null, contactTitle: null, contactSource: 'web',
    contactSearchUrl: 'https://www.google.com/search?q="Soil+band"+management+contact+email',
    linkedinSearchUrl: 'https://www.linkedin.com/search/results/people/?keywords=Soil+band+manager',
    contactStatus: 'found',
  },
  {
    id: 'demo9', name: 'Saving Abel', followers: 295000, genres: ['rock', 'post-grunge', 'southern rock'],
    spotifyUrl: 'https://open.spotify.com/artist/1q9xE8dFqSZXJBb87k3hxW',
    earliestRelease: 2004, label: 'Virgin Records', labelStatus: 'Signed',
    imageUrl: 'https://i.scdn.co/image/ab6761610000e5ebe5f6a7b8c9d0e1f2a3b4c5d6',
    popularity: 43, contactEmail: null, contactPhone: null,
    contactName: null, contactTitle: null, contactSource: null,
    contactSearchUrl: 'https://www.google.com/search?q="Saving+Abel"+management+contact+email',
    linkedinSearchUrl: 'https://www.linkedin.com/search/results/people/?keywords=Saving+Abel+manager',
    contactStatus: 'not_found',
  },
  {
    id: 'demo10', name: 'Shinedown', followers: 980000, genres: ['rock', 'hard rock', 'alternative metal'],
    spotifyUrl: 'https://open.spotify.com/artist/6yJCxee7QumYr820xdIsjo',
    earliestRelease: 2001, label: 'Atlantic Records', labelStatus: 'Signed',
    imageUrl: 'https://i.scdn.co/image/ab6761610000e5ebf6a7b8c9d0e1f2a3b4c5d6e7',
    popularity: 72, contactEmail: 'press@atlanticrecords.com', contactPhone: '+1 (212) 555-0093',
    contactName: 'Lisa Park', contactTitle: 'A&R Manager', contactSource: 'apollo',
    contactSearchUrl: 'https://www.google.com/search?q="Shinedown"+management+contact+email',
    linkedinSearchUrl: 'https://www.linkedin.com/search/results/people/?keywords=Shinedown+band+manager',
    contactStatus: 'found',
  },
];

app.get('/api/demo', (req, res) => {
  res.json({ results: DEMO_BANDS, total: DEMO_BANDS.length, isDemo: true });
});

// ─── Main search endpoint ──────────────────────────────────────────────────────
app.get('/api/search', async (req, res) => {
  try {
    const {
      genres = 'rock',
      minFollowers = 250000,
      maxFollowers = 1000000,
      labelFilter = 'all',
      limit = 20,
    } = req.query;

    const token = await getSpotifyToken();
    const genreList = genres.split(',').map((g) => g.trim());
    const results = [];
    const seen = new Set();

    for (const genre of genreList) {
      let offset = 0;
      const batchTarget = parseInt(limit, 10) * 3;

      while (results.length < parseInt(limit) && offset < batchTarget) {
        const searchResp = await axios.get('https://api.spotify.com/v1/search', {
          headers: { Authorization: `Bearer ${token}` },
          params: { q: `genre:"${genre}"`, type: 'artist', limit: 50, offset, market: 'US' },
        });

        const artists = searchResp.data.artists.items;
        if (!artists.length) break;

        for (const artist of artists) {
          if (results.length >= parseInt(limit)) break;
          if (seen.has(artist.id)) continue;
          seen.add(artist.id);

          const followers = artist.followers.total;
          if (followers < parseInt(minFollowers) || followers > parseInt(maxFollowers)) continue;

          const pre2018 = await hasPreE2018Release(artist.id, token);
          if (!pre2018) continue;

          const [earliestYear, label] = await Promise.all([
            getEarliestReleaseYear(artist.id, token),
            getArtistLabel(artist.id, token),
          ]);

          const labelStatus = classifyLabel(label);
          if (labelFilter !== 'all' && !labelStatus.toLowerCase().includes(labelFilter.toLowerCase()))
            continue;

          // Auto-attempt contact search (Apollo first, Google scrape fallback)
          const contact = await autoFindContact(artist.name);

          results.push({
            id: artist.id,
            name: artist.name,
            followers,
            genres: artist.genres,
            spotifyUrl: artist.external_urls?.spotify,
            earliestRelease: earliestYear,
            label: label || 'Unknown',
            labelStatus,
            imageUrl: artist.images?.[0]?.url || null,
            popularity: artist.popularity,
            contactEmail: contact?.email || null,
            contactPhone: contact?.phone || null,
            contactName: contact?.name || null,
            contactTitle: contact?.title || null,
            contactLinkedin: contact?.linkedinUrl || null,
            contactSource: contact?.email
              ? (process.env.APOLLO_API_KEY ? 'apollo' : 'web')
              : null,
            contactStatus: contact?.email ? 'found' : 'not_found',
            contactSearchUrl: `https://www.google.com/search?q=${encodeURIComponent(`"${artist.name}" band management contact email`)}`,
            linkedinSearchUrl: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${artist.name} band manager`)}`,
          });
        }

        offset += 50;
        if (offset > 1000) break;
      }
    }

    res.json({ results, total: results.length });
  } catch (err) {
    console.error(err.response?.data || err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─── Health check (Railway uses this to confirm the service is up) ────────────
app.get('/health', (req, res) => res.json({ status: 'ok' }));

// ─── Scrape contact from a specific URL ───────────────────────────────────────
app.get('/api/scrape-contact', async (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: 'url required' });
  const email = await scrapeEmailFromUrl(url);
  res.json({ email });
});

if (!process.env.VERCEL) {
  app.listen(PORT, () =>
    console.log(`Band Catalogue Scraper API running on http://localhost:${PORT}`)
  );
}

module.exports = app;
