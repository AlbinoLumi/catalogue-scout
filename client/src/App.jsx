import { useState } from 'react';
import axios from 'axios';
import SearchPanel from './components/SearchPanel';
import ResultsTable from './components/ResultsTable';
import './App.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:3001';

export default function App() {
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [searched, setSearched] = useState(false);
  const [isDemo, setIsDemo] = useState(false);

  async function handleSearch(filters) {
    setLoading(true);
    setError(null);
    setResults([]);
    setIsDemo(false);
    try {
      const params = new URLSearchParams({
        genres: filters.genres.join(','),
        minFollowers: filters.minFollowers,
        maxFollowers: filters.maxFollowers,
        labelFilter: filters.labelFilter,
        limit: filters.limit,
      });
      const { data } = await axios.get(`${API}/api/search?${params}`);
      setResults(data.results);
      setSearched(true);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleLoadDemo() {
    setLoading(true);
    setError(null);
    setResults([]);
    try {
      const { data } = await axios.get(`${API}/api/demo`);
      setResults(data.results);
      setIsDemo(true);
      setSearched(true);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleScrapeContact(url, id) {
    try {
      const { data } = await axios.get(
        `${API}/api/scrape-contact?url=${encodeURIComponent(url)}`
      );
      if (data.email) {
        setResults((prev) =>
          prev.map((r) => (r.id === id ? { ...r, contactEmail: data.email, contactStatus: 'found' } : r))
        );
      }
    } catch { /* silently fail */ }
  }

  return (
    <div className="app">
      <header className="app-header">
        <div className="header-inner">
          <div className="logo">
            <span className="logo-icon">🎸</span>
            <div>
              <h1>Catalogue Scout</h1>
              <p>Find bands ready to sell their catalogue</p>
            </div>
          </div>
          <button className="demo-btn" onClick={handleLoadDemo} disabled={loading}>
            ▶ Load Demo
          </button>
        </div>
      </header>

      <main className="app-main">
        <SearchPanel onSearch={handleSearch} loading={loading} />

        {error && (
          <div className="error-banner">
            <strong>Error:</strong> {error}
          </div>
        )}

        {loading && (
          <div className="loading">
            <div className="spinner" />
            <p>{isDemo ? 'Loading demo data…' : 'Scanning Spotify… this may take 30–60 seconds'}</p>
          </div>
        )}

        {!loading && searched && (
          <>
            {isDemo && (
              <div className="demo-banner">
                Demo mode — showing 10 sample bands. Add Spotify API keys to search live data.
              </div>
            )}
            <ResultsTable results={results} onScrapeContact={handleScrapeContact} />
          </>
        )}
      </main>
    </div>
  );
}
