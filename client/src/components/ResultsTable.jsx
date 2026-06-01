import { useState } from 'react';
import './ResultsTable.css';

const STATUS_COLOR = {
  Independent: '#22c55e',
  'Indie/Small Label': '#f59e0b',
  Signed: '#ef4444',
  Unknown: '#64748b',
};

function formatFollowers(n) {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M';
  return (n / 1_000).toFixed(0) + 'K';
}

export default function ResultsTable({ results, onScrapeContact }) {
  const [scraping, setScraping] = useState({});
  const [websiteInputs, setWebsiteInputs] = useState({});
  const [sortKey, setSortKey] = useState('followers');
  const [sortDir, setSortDir] = useState('desc');
  const [exportMsg, setExportMsg] = useState('');

  function handleSort(key) {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else { setSortKey(key); setSortDir('desc'); }
  }

  const sorted = [...results].sort((a, b) => {
    const av = a[sortKey] ?? '';
    const bv = b[sortKey] ?? '';
    const cmp = typeof av === 'number' ? av - bv : String(av).localeCompare(String(bv));
    return sortDir === 'asc' ? cmp : -cmp;
  });

  async function scrape(id, url) {
    setScraping((p) => ({ ...p, [id]: true }));
    await onScrapeContact(url, id);
    setScraping((p) => ({ ...p, [id]: false }));
  }

  function exportCSV() {
    const header = ['Name', 'Followers', 'Genres', 'Earliest Release', 'Label', 'Status', 'Contact Name', 'Contact Title', 'Email', 'Phone', 'Source', 'Spotify URL', 'Contact Search'];
    const rows = sorted.map((r) => [
      `"${r.name}"`,
      r.followers,
      `"${r.genres.join('; ')}"`,
      r.earliestRelease,
      `"${r.label}"`,
      r.labelStatus,
      `"${r.contactName || ''}"`,
      `"${r.contactTitle || ''}"`,
      r.contactEmail || '',
      r.contactPhone || '',
      r.contactSource || '',
      r.spotifyUrl,
      r.contactSearchUrl,
    ]);
    const csv = [header, ...rows].map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `catalogue-scout-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setExportMsg('CSV exported!');
    setTimeout(() => setExportMsg(''), 3000);
  }

  if (!results.length) {
    return (
      <div className="no-results">
        <p>No bands found matching your filters. Try broadening your search.</p>
      </div>
    );
  }

  const SortIcon = ({ k }) =>
    sortKey === k ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ' ↕';

  return (
    <div className="results-wrap">
      <div className="results-header">
        <div>
          <h2>Results</h2>
          <span className="results-count">{results.length} bands found</span>
        </div>
        <button className="export-btn" onClick={exportCSV}>
          Export CSV {exportMsg && <span className="export-msg">{exportMsg}</span>}
        </button>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 48 }}></th>
              <th onClick={() => handleSort('name')} className="sortable">
                Band <SortIcon k="name" />
              </th>
              <th onClick={() => handleSort('followers')} className="sortable">
                Followers <SortIcon k="followers" />
              </th>
              <th onClick={() => handleSort('earliestRelease')} className="sortable">
                First Release <SortIcon k="earliestRelease" />
              </th>
              <th>Genres</th>
              <th onClick={() => handleSort('label')} className="sortable">
                Label <SortIcon k="label" />
              </th>
              <th onClick={() => handleSort('labelStatus')} className="sortable">
                Status <SortIcon k="labelStatus" />
              </th>
              <th>Contact</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((band) => (
              <tr key={band.id}>
                <td>
                  {band.imageUrl ? (
                    <img src={band.imageUrl} alt={band.name} className="band-img" />
                  ) : (
                    <div className="band-img-placeholder" />
                  )}
                </td>
                <td>
                  <a href={band.spotifyUrl} target="_blank" rel="noreferrer" className="band-name">
                    {band.name}
                  </a>
                  <div className="popularity">Popularity: {band.popularity}/100</div>
                </td>
                <td className="mono">{formatFollowers(band.followers)}</td>
                <td className="mono">{band.earliestRelease ?? '—'}</td>
                <td>
                  <div className="genre-tags">
                    {band.genres.slice(0, 3).map((g) => (
                      <span key={g} className="genre-tag">{g}</span>
                    ))}
                  </div>
                </td>
                <td className="label-cell">{band.label}</td>
                <td>
                  <span
                    className="status-badge"
                    style={{ color: STATUS_COLOR[band.labelStatus] }}
                  >
                    {band.labelStatus}
                  </span>
                </td>
                <td>
                  <div className="contact-cell">
                    {band.contactEmail ? (
                      <div>
                        {band.contactName && (
                          <div className="contact-person">
                            <span className="contact-name">{band.contactName}</span>
                            {band.contactTitle && (
                              <span className="contact-title"> · {band.contactTitle}</span>
                            )}
                          </div>
                        )}
                        <a href={`mailto:${band.contactEmail}`} className="email-link">
                          {band.contactEmail}
                        </a>
                        {band.contactPhone && (
                          <a href={`tel:${band.contactPhone}`} className="phone-link">
                            {band.contactPhone}
                          </a>
                        )}
                        <div className="search-links" style={{ marginTop: 4 }}>
                          {band.contactLinkedin && (
                            <a href={band.contactLinkedin} target="_blank" rel="noreferrer">Profile</a>
                          )}
                          <a href={band.contactSearchUrl} target="_blank" rel="noreferrer">Google</a>
                          <a href={band.linkedinSearchUrl} target="_blank" rel="noreferrer">LinkedIn</a>
                          {band.contactSource === 'apollo' && (
                            <span className="source-badge">via Apollo</span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="contact-actions">
                        <div className="website-row">
                          <input
                            type="text"
                            placeholder="Paste website URL…"
                            className="website-input"
                            value={websiteInputs[band.id] || ''}
                            onChange={(e) =>
                              setWebsiteInputs((p) => ({ ...p, [band.id]: e.target.value }))
                            }
                          />
                          <button
                            className="scrape-btn"
                            disabled={scraping[band.id] || !websiteInputs[band.id]}
                            onClick={() => scrape(band.id, websiteInputs[band.id])}
                          >
                            {scraping[band.id] ? '…' : 'Find Email'}
                          </button>
                        </div>
                        <div className="search-links">
                          <a href={band.contactSearchUrl} target="_blank" rel="noreferrer">
                            Google Search
                          </a>
                          <a href={band.linkedinSearchUrl} target="_blank" rel="noreferrer">
                            LinkedIn
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
