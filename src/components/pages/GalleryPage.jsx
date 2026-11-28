import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { cities, countriesByYear } from '../../data/cities';
import { thumbSrc } from '../../utils/thumb';
import PhotoLightbox from '../landing/PhotoLightbox';
import { useMatchMedia } from '../../hooks/useMatchMedia';

// ── Derived data ──────────────────────────────────────────────────────────────

// Chronological (by earliest visit), not raw array order — matches Home's
// index, which previously hand-maintained its own, different order.
const countries = countriesByYear;

// Same chronological order, applied to the cities themselves — not just
// the filter pills above. Without this, buildPhotoList below walked
// `cities` in raw array order (China, Japan, South Korea, by whichever
// order they were first added to cities.js), so the "Location" grid's own
// country dividers read China -> Japan -> South Korea while the pills
// directly above them already read China -> South Korea -> Japan. Same
// three countries, two different orders, on the same page. Cities within
// a country keep their existing relative order — only country-level
// grouping was ever mismatched.
const CITIES_BY_COUNTRY_YEAR = countriesByYear.flatMap(
  (country) => cities.filter((c) => c.country === country),
);

// Build a flat photo list from every city.
// Deduped by `src`: a hero is often also the first entry in photos[].
// Absolute floor for a photo with no takenAt at all — every photo written
// by import-photos.mjs or the backfill script has one (see
// scripts/lib/taken-at.mjs's own fallback chain), so this only guards
// against genuinely hand-edited cities.js entries that skipped both.
// Oldest possible value: sorts to the very end of "Latest" rather than
// throwing or landing implausibly at the top.
const NO_DATE = '1970-01-01T00:00:00.000Z';

function buildPhotoList() {
  const list = [];
  const seen = new Set();
  const push = (src, orientation, city, alt, takenAt) => {
    if (!src || seen.has(src)) return;
    seen.add(src);
    // alt carried through from cities.js. It was being dropped here, so every
    // grid image announced only its city name even where a real description
    // existed; CityPage was already using photo.alt correctly.
    // year rides along too, for the scroll dividers below — real capture
    // data, not a decorative label. takenAt is the per-photo counterpart
    // used by the "Latest" sort — year alone is too coarse to order by.
    list.push({ src, city: city.name, country: city.country, slug: city.slug, year: city.year, orientation, alt, takenAt: takenAt ?? NO_DATE });
  };

  CITIES_BY_COUNTRY_YEAR.forEach(city => {
    if (city.heroImage && !city.heroImage.includes('placeholder')) {
      // The hero file usually appears in city.photos too, where it carries a
      // real description. Because the hero is pushed first and `seen` dedupes
      // by src, pushing it without that alt (or takenAt) made the described,
      // dated version unreachable and left the grid announcing "City,
      // Country" with no sortable date behind it.
      const heroEntry = city.photos?.find(
        (ph) => (typeof ph === 'string' ? ph : ph.src) === city.heroImage,
      );
      const heroObj = typeof heroEntry === 'object' ? heroEntry : undefined;
      push(city.heroImage, 'landscape', city, heroObj?.alt, heroObj?.takenAt);
    }
    city.photos.forEach(photo => {
      const src         = typeof photo === 'string' ? photo : photo.src;
      const orientation = typeof photo === 'string' ? 'landscape' : (photo.orientation ?? 'landscape');
      const alt         = typeof photo === 'string' ? undefined : photo.alt;
      const takenAt      = typeof photo === 'string' ? undefined : photo.takenAt;
      push(src, orientation, city, alt, takenAt);
    });
  });
  return list;
}

const ALL_PHOTOS = buildPhotoList();

// ── Component ─────────────────────────────────────────────────────────────────

export default function GalleryPage() {
  // The URL is the source of truth for filter AND lightbox state, not
  // separate useState — that's the whole fix. Before this, a refresh, a
  // shared link, or the back button all silently dropped a visitor back
  // to "All" with no way to see or return to what they were actually
  // looking at; opening the lightbox didn't touch the URL at all, so
  // back (or an OS back-gesture on mobile) exited the whole page instead
  // of just closing the photo.
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  // Up to 129 grid tiles staggering in with a scale animation is exactly
  // the pattern prefers-reduced-motion exists to suppress — this page
  // never checked it at all.
  const reduceMotion = useMatchMedia('(prefers-reduced-motion: reduce)');

  const cityParam = searchParams.get('city');
  // Derive the country from the city's own data rather than trusting a
  // second, possibly-missing or mismatched `country` param — a link with
  // only ?city= (hand-edited, or an older link format) still resolves
  // correctly instead of leaving the filter pills' active-state out of
  // sync with what's actually showing in the grid.
  const cityMeta   = cityParam ? cities.find(c => c.name === cityParam) : null;
  const selCity    = cityParam || null;
  const selCountry = cityMeta ? cityMeta.country : (searchParams.get('country') || null);
  // Orthogonal to filtering, not a third filter level. "Latest" is the
  // default, so it's never written to the URL — its absence already means
  // it, and any value other than 'location' (including old ?sort=latest
  // links) reads as it. Only the non-default, Location, is spelled out.
  const sortLocation = searchParams.get('sort') === 'location';
  const sortLatest   = !sortLocation;

  // ── Navigation helpers ──────────────────────────────────────────────────────
  // Plain pushes (not `replace`) on purpose: each filter change is a real
  // step in browser history, so back steps out one selection at a time
  // instead of leaving the page entirely — the exact behavior missing
  // before.
  //
  // Each helper carries `sort` forward explicitly. setSearchParams replaces
  // the whole query string, not just the keys it's given — without this, the
  // first filter click after choosing "Location" would silently reset the
  // sort back to "Latest" along with it, even though the two are meant to be
  // independent choices.
  const withSort = (params) => (sortLocation ? { ...params, sort: 'location' } : params);

  const clearAll      = () => setSearchParams(withSort({}));
  const selectCountry = (c) => setSearchParams(withSort({ country: c }));
  const selectCity    = (name) => {
    const meta = cities.find(c => c.name === name);
    setSearchParams(withSort(meta ? { country: meta.country, city: name } : { city: name }));
  };
  // Changing sort order reshuffles which photo sits at any given grid
  // position, so an open lightbox (?photo=<index>) is no longer pointing at
  // what it was — same reasoning as why a filter change closes it too.
  const selectSort = (latest) => {
    const next = new URLSearchParams(searchParams);
    if (latest) next.delete('sort'); else next.set('sort', 'location');
    next.delete('photo');
    setSearchParams(next);
  };

  // ── Derived state ───────────────────────────────────────────────────────────

  const filtered = useMemo(() => {
    const base = selCity ? ALL_PHOTOS.filter(p => p.city === selCity)
      : selCountry ? ALL_PHOTOS.filter(p => p.country === selCountry)
      : ALL_PHOTOS;
    if (!sortLatest) return base;
    // Newest capture first. localeCompare on ISO 8601 strings sorts
    // chronologically with no Date parsing at render time — the whole
    // point of resolving takenAt once, at import/backfill time, instead of
    // here. Array.prototype.sort is stable, so same-instant fallback dates
    // (see NO_DATE / resolveTakenAt) keep their existing location-grouped
    // relative order rather than shuffling.
    return [...base].sort((a, b) => b.takenAt.localeCompare(a.takenAt));
  }, [selCity, selCountry, sortLatest]);

  // Lightbox index lives in ?photo= for the same reason the filter does —
  // shareable, refresh-safe, and (the part that was still missing) a real
  // step in browser history, so back closes the photo instead of leaving
  // the page. Bounds-checked against the CURRENT filtered set: a stale or
  // hand-edited index just fails closed rather than crashing or showing
  // the wrong photo, and a filter that changes out from under an open
  // lightbox (only reachable via back/forward, since clicks can't reach
  // the pills while the lightbox covers them) closes it the same way,
  // for the same reason.
  const photoParam = searchParams.get('photo');
  const photoIndex = photoParam !== null ? Number(photoParam) : NaN;
  const lightboxIndex = Number.isInteger(photoIndex) && photoIndex >= 0 && photoIndex < filtered.length
    ? photoIndex
    : null;

  // Whichever grid button opened the lightbox, so closing it (however that
  // happens — Escape, the close button, the backdrop) returns keyboard focus
  // to where it left off instead of dropping it back to the document body.
  const lightboxTrigger = useRef(null);
  // Tracks whether *this component* pushed the current ?photo= history
  // entry (a grid click) versus it already being in the URL on arrival (a
  // direct/shared link). Only the first case has an internal entry worth
  // popping — closing via browser back() on the second would leave the
  // site entirely, taking the visitor to whatever page linked here.
  const openedInternally = useRef(false);

  // Drives the border on the sticky filter bar (see .gallery-filter in
  // App.css). A zero-height sentinel sits just above the filter row; once
  // it scrolls out of view under the fixed navbar, the filter itself must
  // be pinned rather than in its normal document position, so this is a
  // cheap, scroll-listener-free way to know "stuck" without measuring
  // position on every scroll event.
  const filterSentinel = useRef(null);
  const [filterStuck, setFilterStuck] = useState(false);

  useEffect(() => {
    const el = filterSentinel.current;
    if (!el) return;
    // Same offset the sticky filter uses for `top` (App.css): the navbar's
    // real measured height, published as --nav-h by Navbar.jsx. Keeps
    // "stuck" flipping exactly as the filter reaches the navbar's bottom
    // edge, at any breakpoint, instead of a hardcoded 66px.
    const navH = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--nav-h'),
    ) || 66;
    const observer = new IntersectionObserver(
      ([entry]) => setFilterStuck(!entry.isIntersecting),
      { rootMargin: `-${navH}px 0px 0px 0px` },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const openLightbox = (e, i) => {
    lightboxTrigger.current = e.currentTarget;
    openedInternally.current = true;
    const next = new URLSearchParams(searchParams);
    next.set('photo', String(i));
    setSearchParams(next);
  };
  const closeLightbox = () => {
    if (openedInternally.current) {
      navigate(-1);
    } else {
      const next = new URLSearchParams(searchParams);
      next.delete('photo');
      setSearchParams(next, { replace: true });
    }
    openedInternally.current = false;
    lightboxTrigger.current?.focus();
  };
  // Prev/Next replace rather than push: browsing ten photos in one
  // lightbox session should still be one back-press to leave, not ten.
  const goToPhoto = (i) => {
    const next = new URLSearchParams(searchParams);
    next.set('photo', String(i));
    setSearchParams(next, { replace: true });
  };

  // Sorted by photo count, most substantial first — not just for the
  // visual rhythm break below (see .gallery-filter__row--sub in App.css):
  // a country's biggest collections lead the row instead of whatever
  // order they happen to sit in in cities.js, which matters most exactly
  // when there are enough cities that a visitor won't necessarily scan
  // every pill. Safe to sort in place: .filter() already returns a fresh
  // array, not the shared `cities` reference.
  const activeCities = useMemo(
    () => selCountry
      ? cities.filter(c => c.country === selCountry)
          .sort((a, b) => b.photos.length - a.photos.length)
      : [],
    [selCountry],
  );

  // Tally text — lives in the page header now, not the filter row (see JSX
  // below), so it reads standalone rather than beside the pill it refers to.
  // Always "how many photos am I looking at right now" — the previous
  // "13 / 46" city-vs-country comparison needed that adjacency to make
  // sense and wouldn't have up in the header.
  const tallyText = useMemo(
    () => `${filtered.length} photo${filtered.length === 1 ? '' : 's'}`,
    [filtered],
  );

  // Was a hardcoded "All photos across Asia" that never changed — a
  // visitor filtered down to Macau's one photo still read that line
  // above a tally that plainly contradicted it.
  const subtitleText = useMemo(() => {
    // selCountry can be null here even with selCity set — an unrecognized
    // ?city= (garbage input, a typo'd or stale link) fails the cities.js
    // lookup that would normally derive it. Found by testing exactly that
    // input, not assumed: without this branch the template literal below
    // stringifies null as the literal word "null" in the visible copy.
    if (selCity)    return selCountry ? `Photos from ${selCity}, ${selCountry}` : `Photos from ${selCity}`;
    if (selCountry) return `Photos from ${selCountry}`;
    return 'All photos across Asia';
  }, [selCity, selCountry]);

  const activeLabel = selCity ?? selCountry ?? 'All';
  const isEmpty = filtered.length === 0;

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <motion.div
      className="gallery-page"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduceMotion ? 0 : 0.5 }}
    >
      <div className="gallery-page__header">
        <h1 className="gallery-page__title">Gallery</h1>
        {/* Tally lives here now, not in the filter row below — see the
            comment on tallyText. Keeping it out of the pills entirely means
            it never has to compete with them for space, at any width. */}
        <div className="gallery-page__subrow">
          <AnimatePresence mode="wait">
            <motion.p
              key={subtitleText}
              className="gallery-page__sub"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              {subtitleText}
            </motion.p>
          </AnimatePresence>
          <AnimatePresence mode="wait">
            <motion.span
              key={tallyText}
              className="gallery-page__tally"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              {tallyText}
            </motion.span>
          </AnimatePresence>
        </div>
      </div>

      {/* Zero-height marker the sticky filter's own "stuck" state is
          derived from — see the IntersectionObserver above. */}
      <div ref={filterSentinel} aria-hidden="true" />

      {/* ── Filter nav ──
          Pills wrap instead of scrolling — every option is visible without
          a sideways swipe, which is the whole point of a filter list; one
          you can't see all of isn't really a filter, it's a maze. Sticky
          under the navbar so it's never more than a glance away, even 129
          unfiltered photos deep. */}
      <div className={`gallery-filter${filterStuck ? ' gallery-filter--stuck' : ''}`}>

        {/* Row 1 — All + Countries, sort at the far edge */}
        <div className="gallery-filter__row gallery-filter__row--main">
          <FilterPill
            label="All"
            active={!selCountry && !selCity}
            onClick={clearAll}
            levelId="country"
          />
          <span className="gallery-filter__divider" />
          {countries.map(country => (
            <FilterPill
              key={country}
              label={country}
              active={selCountry === country}
              onClick={() => selectCountry(country)}
              levelId="country"
            />
          ))}

          {/* Orthogonal to the pills above, not a third one — a filled
              segmented toggle rather than another outline pill, so it
              reads as a different kind of control (how the list is
              ordered) rather than one more thing to pick from (what's in
              it). margin-left:auto pushes it to the row's far edge while
              this row still wraps normally on narrow screens; it never
              gets caught in the pointer:coarse "hide while stuck" rule
              below, which only targets the city sub-row — this is a
              persistent control, not a drill-down level. */}
          <div className="gallery-sort" role="group" aria-label="Sort photos by">
            <button
              type="button"
              className={`gallery-sort__option${sortLatest ? ' gallery-sort__option--active' : ''}`}
              aria-current={sortLatest ? 'true' : undefined}
              onClick={() => selectSort(true)}
            >
              Latest
            </button>
            <button
              type="button"
              className={`gallery-sort__option${!sortLatest ? ' gallery-sort__option--active' : ''}`}
              aria-current={!sortLatest ? 'true' : undefined}
              onClick={() => selectSort(false)}
            >
              Location
            </button>
          </div>
        </div>

        {/* Row 2 — Cities (shown when a country is selected) */}
        <AnimatePresence>
          {activeCities.length > 0 && (
            <motion.div
              key="city-row"
              className="gallery-filter__row gallery-filter__row--sub"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
            >
              {activeCities.map(city => (
                <FilterPill
                  key={city.slug}
                  label={city.name}
                  active={selCity === city.name}
                  onClick={() => selectCity(city.name)}
                  levelId="city"
                />
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Photo grid */}
      {isEmpty ? (
        <div className="gallery-empty">
          <p>No photos yet for <strong>{activeLabel}</strong>. Check back soon.</p>
        </div>
      ) : (
        <div className="gallery-grid">
          <AnimatePresence>
            {filtered.flatMap((photo, i) => {
              const nodes = [];
              const prev = filtered[i - 1];

              // Scroll dividers: the one thing this grid was missing. Scrolling
              // the unfiltered wall used to lose "the journey is the organizing
              // idea" the moment a visitor stopped hovering — nothing marked
              // where one city ended and the next began. Real content
              // boundaries only: never shown once a single city is selected,
              // since the active filter pill already says where you are.
              // Country tier only fires in the true "All" view — it's the
              // only context that ever spans more than one country.
              // Location-sort only: these are place boundaries in a
              // place-grouped list. Sorted by Latest, adjacent photos are
              // adjacent because of when they were taken, not where —
              // grouping them under a city heading they may not share with
              // their actual neighbor would misdescribe the order they're
              // actually in.
              const isNewCity    = !sortLatest && !selCity && (i === 0 || photo.city !== prev.city);
              const isNewCountry = isNewCity && !selCountry && (i === 0 || photo.country !== prev.country);
              if (isNewCity) {
                // Heading level follows what's actually above it in the
                // document, not a fixed template: nested under a country h2
                // in the unfiltered view, it's an h3; with a country already
                // selected there's no h2 in this grid at all, so the city
                // label is the top of the outline here and needs to be an h2
                // itself — an h3 with no h2 before it is a skipped level.
                const CityTag = selCountry ? 'h2' : 'h3';
                nodes.push(
                  <motion.div
                    key={`divider-${photo.city}`}
                    className={`gallery-divider${isNewCountry ? ' gallery-divider--country' : ''}`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.3 }}
                  >
                    {/* Real headings, not styled spans: a screen-reader user
                        can jump this 129-photo wall by heading the same way
                        a sighted visitor scans it by eye — otherwise the
                        "no place context" gap this divider exists to fix
                        would still stand for anyone navigating that way. */}
                    {isNewCountry && (
                      <h2 className="gallery-divider__country">{photo.country}</h2>
                    )}
                    <CityTag className="gallery-divider__city">
                      {photo.city}{photo.year ? ` · ${photo.year}` : ''}
                    </CityTag>
                  </motion.div>,
                );
              }

              nodes.push(
                <motion.button
                  key={photo.src}
                  type="button"
                  // gallery-item--<orientation> only matters above the 900px
                  // breakpoint (see .gallery-grid in App.css): that's the
                  // mosaic-with-captions design. Below it, a dense uncaptioned
                  // square wall — the modifier class is simply unused there.
                  className={`gallery-item gallery-item--${photo.orientation ?? 'landscape'}`}
                  // Up to 129 tiles staggering in with a scale animation is
                  // exactly the pattern reduced motion exists to suppress —
                  // initial:false skips the mount animation entirely rather
                  // than just speeding it up, same as elsewhere on the site.
                  initial={reduceMotion ? false : { opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  // A per-item stagger up to 0.25s reads nicely on one
                  // filter click (a single cascading reveal) but was also
                  // governing EXIT — up to 129 outgoing tiles fading out
                  // with the same staggered delay meant a leaving filter's
                  // last items could take up to ~0.5s to actually clear
                  // the DOM. Switching filters again inside that window
                  // (verified: clicking through country tabs at normal
                  // speed) let multiple filters' worth of stale nodes pile
                  // up before any of them finished settling. Exit now
                  // carries its own fast, unstaggered transition — every
                  // outgoing tile clears together in under 150ms
                  // regardless of how many there are — while entering
                  // tiles keep the cascade.
                  exit={{ opacity: 0, transition: { duration: 0.12 } }}
                  transition={reduceMotion ? { duration: 0 } : { duration: 0.25, delay: Math.min(i * 0.03, 0.25) }}
                  onClick={(e) => openLightbox(e, i)}
                  aria-label={photo.alt || `${photo.city}, ${photo.country}`}
                >
                  {/* alt="": the aria-label above already names the photo for
                      assistive tech either way. The overlay caption below is
                      only shown above 900px (on hover) — it's rendered
                      unconditionally and hidden in CSS on narrower screens,
                      not removed from the DOM, so nothing here needs to know
                      which design is currently active. */}
                  <img
                    src={thumbSrc(photo.src)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                  <div className="gallery-item__overlay">
                    <span className="gallery-item__city">{photo.city}</span>
                    <span className="gallery-item__country">{photo.country}</span>
                  </div>
                </motion.button>,
              );

              return nodes;
            })}
          </AnimatePresence>
        </div>
      )}

      {/* Closing beat — Home has one ("The archive grows after every
          trip."), Gallery and City pages didn't: they ran straight from
          the last photo into the footer. Gallery is the page a skimming
          visitor is statistically most likely to end their visit on, so
          it's the one page most in need of this, not least. Same
          sentiment as Home's closer, reworded rather than duplicated, and
          worded to hold regardless of filter state — "everything" means
          whatever's currently shown, all 129 or one city's handful alike. */}
      {!isEmpty && (
        <div className="gallery-closer">
          <p className="gallery-closer__lead">
            That&rsquo;s everything — for now. The archive grows after every trip.
          </p>
          <Link className="gallery-closer__cta" to="/contact">Get in touch</Link>
        </div>
      )}

      {/* Lightbox */}
      <AnimatePresence>
        {lightboxIndex !== null && (
          <PhotoLightbox
            photos={filtered}
            index={lightboxIndex}
            onClose={closeLightbox}
            onPrev={() => goToPhoto((lightboxIndex - 1 + filtered.length) % filtered.length)}
            onNext={() => goToPhoto((lightboxIndex + 1) % filtered.length)}
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ── FilterPill ────────────────────────────────────────────────────────────────

function FilterPill({ label, active, onClick, levelId = 'country' }) {
  return (
    <button
      className={`gallery-filter__pill${active ? ' gallery-filter__pill--active' : ''}`}
      onClick={onClick}
      // aria-current, not aria-pressed: these pills are a mutually-exclusive
      // set (picking one deactivates whichever else was active), which is
      // what aria-current — "the current item within a set" — describes.
      // aria-pressed declares a two-state toggle on that one button alone,
      // which isn't what's happening here. Sighted visitors already get
      // this from the border/underline/bar; screen-reader users got
      // nothing before this.
      aria-current={active ? 'true' : undefined}
    >
      {label}
      {active && (
        <motion.span
          className="gallery-filter__pill-bar"
          layoutId={`filter-bar-${levelId}`}
          transition={{ type: 'spring', stiffness: 400, damping: 30 }}
        />
      )}
    </button>
  );
}
