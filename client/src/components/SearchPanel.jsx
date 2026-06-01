import { useState } from 'react';
import './SearchPanel.css';

const GENRE_OPTIONS = [
  'rock', 'metal', 'hard rock', 'punk', 'alternative rock',
  'indie rock', 'classic rock', 'heavy metal', 'thrash metal',
  'death metal', 'black metal', 'grunge', 'post-rock', 'prog rock',
  'emo', 'pop punk', 'metalcore', 'post-hardcore', 'doom metal',
  'stoner rock',
];

const DEFAULT_FILTERS = {
  genres: ['rock', 'metal'],
  minFollowers: 250000,
  maxFollowers: 1000000,
  labelFilter: 'all',
  limit: 20,
};

export default function SearchPanel({ onSearch, loading }) {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);

  function toggleGenre(g) {
    setFilters((prev) => ({
      ...prev,
      genres: prev.genres.includes(g)
        ? prev.genres.filter((x) => x !== g)
        : [...prev.genres, g],
    }));
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!filters.genres.length) return alert('Select at least one genre.');
    onSearch(filters);
  }

  return (
    <form className="search-panel" onSubmit={handleSubmit}>
      <div className="panel-title">
        <h2>Search Filters</h2>
        <p>All results will have releases from 2017 or earlier (mandatory catalogue age filter)</p>
      </div>

      {/* Genres */}
      <div className="field-group">
        <label>Genres</label>
        <div className="genre-grid">
          {GENRE_OPTIONS.map((g) => (
            <button
              key={g}
              type="button"
              className={`genre-chip ${filters.genres.includes(g) ? 'active' : ''}`}
              onClick={() => toggleGenre(g)}
            >
              {g}
            </button>
          ))}
        </div>
      </div>

      {/* Follower range */}
      <div className="field-row">
        <div className="field-group">
          <label>Min Followers</label>
          <input
            type="number"
            value={filters.minFollowers}
            min={0}
            onChange={(e) =>
              setFilters((p) => ({ ...p, minFollowers: parseInt(e.target.value) }))
            }
          />
        </div>
        <div className="field-group">
          <label>Max Followers</label>
          <input
            type="number"
            value={filters.maxFollowers}
            min={0}
            onChange={(e) =>
              setFilters((p) => ({ ...p, maxFollowers: parseInt(e.target.value) }))
            }
          />
        </div>
        <div className="field-group">
          <label>Results Limit</label>
          <select
            value={filters.limit}
            onChange={(e) =>
              setFilters((p) => ({ ...p, limit: parseInt(e.target.value) }))
            }
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
            <option value={200}>200</option>
            <option value={500}>500</option>
            <option value={99999}>All</option>
          </select>
        </div>
      </div>

      {/* Label filter */}
      <div className="field-group">
        <label>Band Status</label>
        <div className="radio-group">
          {[
            { value: 'all', label: 'All' },
            { value: 'independent', label: 'Independent / Small Label' },
            { value: 'signed', label: 'Signed (Major)' },
          ].map(({ value, label }) => (
            <label key={value} className="radio-label">
              <input
                type="radio"
                name="labelFilter"
                value={value}
                checked={filters.labelFilter === value}
                onChange={() => setFilters((p) => ({ ...p, labelFilter: value }))}
              />
              {label}
            </label>
          ))}
        </div>
      </div>

      <button type="submit" className="search-btn" disabled={loading}>
        {loading ? 'Scanning…' : 'Find Bands'}
      </button>
    </form>
  );
}
