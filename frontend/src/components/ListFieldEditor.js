import React, { useEffect, useMemo, useRef, useState } from 'react';

function ListFieldEditor({
  label,
  name,
  items,
  parse,
  placeholder,
  pastePlaceholder,
  pasteHint,
  addLabel,
  multiline = false,
  hasSections,
  section,
  onArrayChange,
  onAddArrayItem,
  onRemoveArrayItem,
  onInsertArrayItem,
  onMoveArrayItem,
  onSetArray,
  itemNoun = 'item',
}) {
  const [mode, setMode] = useState('individual');
  const [pasteText, setPasteText] = useState('');
  // Row inputs by their index in the full array, so a new or moved row can get focus.
  const inputRefs = useRef(new Map());
  const [focusIndex, setFocusIndex] = useState(null);
  useEffect(() => {
    if (focusIndex === null) return;
    inputRefs.current.get(focusIndex)?.focus();
    setFocusIndex(null);
  }, [focusIndex, items]);

  const parsed = useMemo(() => parse(pasteText), [pasteText, parse]);

  // When sections are on, only the currently selected section's items (and
  // their original indices into the full array) are shown/edited here —
  // every other section's items live in `items` untouched, off-screen.
  const visibleEntries = useMemo(() => {
    const withIndex = items.map((item, index) => ({ item, index }));
    return hasSections ? withIndex.filter(({ item }) => item.section === section) : withIndex;
  }, [items, hasSections, section]);

  const hasContent = visibleEntries.some(({ item }) => item.text.trim());

  // Splices a full replacement for this section's contiguous run back into
  // the full array, leaving every other section's items in place. Any
  // section label a paste happened to detect is overridden to the section
  // already selected — sections are managed explicitly via the section list,
  // not re-derived from pasted text once they're turned on.
  const replaceVisible = (nextItems) => {
    if (!hasSections) return nextItems;
    const tagged = nextItems.map((item) => ({ ...item, section }));
    const runIndices = [];
    items.forEach((item, i) => {
      if (item.section === section) runIndices.push(i);
    });
    if (!runIndices.length) return [...items, ...tagged];
    const first = runIndices[0];
    const last = runIndices[runIndices.length - 1];
    return [...items.slice(0, first), ...tagged, ...items.slice(last + 1)];
  };

  const apply = (nextItems) => {
    onSetArray(name, replaceVisible(nextItems));
    setPasteText('');
    setMode('individual');
  };

  // Enter in a one-line row starts a new row below it (rather than submitting
  // the whole form half-finished).
  const handleKeyDown = (e, index) => {
    if (multiline || e.key !== 'Enter' || !onInsertArrayItem) return;
    e.preventDefault();
    onInsertArrayItem(name, index);
    setFocusIndex(index + 1);
  };

  const move = (from, to) => {
    onMoveArrayItem(name, from, to);
    setFocusIndex(to);
  };

  const renderItemInput = (item, index, position) => {
    const shared = {
      value: item.text,
      onChange: (e) => onArrayChange(index, name, e.target.value),
      onKeyDown: (e) => handleKeyDown(e, index),
      placeholder,
      'aria-label': `${itemNoun} ${position + 1}`,
      ref: (el) => (el ? inputRefs.current.set(index, el) : inputRefs.current.delete(index)),
    };
    return multiline
      ? <textarea {...shared} style={{ flex: 1, minHeight: '60px' }} />
      : <input type="text" {...shared} style={{ flex: 1 }} />;
  };

  const renderItemRow = ({ item, index }, position) => {
    const prev = visibleEntries[position - 1];
    const next = visibleEntries[position + 1];
    const many = visibleEntries.length > 1;
    return (
      <div key={index} className={`list-row ${multiline ? 'list-row-multiline' : ''}`}>
        {multiline && <span className="list-row-number" aria-hidden="true">{position + 1}.</span>}
        {renderItemInput(item, index, position)}
        {many && onMoveArrayItem && (
          <>
            <button type="button" className="btn btn-secondary btn-small" disabled={!prev}
              aria-label={`Move ${itemNoun} ${position + 1} up`} title="Move up"
              onClick={() => move(index, prev.index)}>↑</button>
            <button type="button" className="btn btn-secondary btn-small" disabled={!next}
              aria-label={`Move ${itemNoun} ${position + 1} down`} title="Move down"
              onClick={() => move(index, next.index)}>↓</button>
          </>
        )}
        {multiline && onInsertArrayItem && (
          <button type="button" className="btn btn-secondary btn-small"
            aria-label={`Add a ${itemNoun} after ${itemNoun} ${position + 1}`} title="Add one below"
            onClick={() => { onInsertArrayItem(name, index); setFocusIndex(index + 1); }}>+</button>
        )}
        {many && (
          <button
            type="button"
            className="btn btn-danger btn-small"
            aria-label={`Remove ${itemNoun} ${position + 1}`}
            title="Remove"
            onClick={() => onRemoveArrayItem(index, name)}
          >
            ✕
          </button>
        )}
      </div>
    );
  };

  const renderItems = () => (
    <>
      {visibleEntries.map(renderItemRow)}
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => {
          onAddArrayItem(name, hasSections ? section : null);
          // The new row lands after this list's last row.
          const last = visibleEntries[visibleEntries.length - 1];
          setFocusIndex(last ? last.index + 1 : items.length);
        }}
        style={{ marginTop: '8px' }}
      >
        {addLabel}
      </button>
    </>
  );

  return (
    <div className="form-group">
      <label>{label}</label>

      <div className="list-tabs">
        <button
          type="button"
          className={`list-tab ${mode === 'individual' ? 'active' : ''}`}
          onClick={() => setMode('individual')}
        >
          Add individually
        </button>
        <button
          type="button"
          className={`list-tab ${mode === 'paste' ? 'active' : ''}`}
          onClick={() => setMode('paste')}
        >
          Paste &amp; parse
        </button>
      </div>

      {mode === 'individual' && renderItems()}
      {mode === 'individual' && !multiline && onInsertArrayItem && (
        <p className="paste-hint">Press Enter to start a new line below.</p>
      )}

      {mode === 'paste' && (
        <>
          <textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={pastePlaceholder}
            style={{ minHeight: '140px' }}
          />
          <p className="paste-hint">{pasteHint}</p>

          {parsed.length > 0 && (
            <div className="paste-preview-wrapper">
              <div className="paste-preview-count">
                Found {parsed.length} {parsed.length === 1 ? 'item' : 'items'}:
              </div>
              <ol>
                {parsed.map((item, i) => <li key={i}>{item.text}</li>)}
              </ol>
            </div>
          )}

          <div className="paste-actions">
            {hasContent && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={!parsed.length}
                onClick={() => apply([...visibleEntries.map(({ item }) => item).filter((item) => item.text.trim()), ...parsed])}
              >
                Append {parsed.length || ''}
              </button>
            )}
            <button
              type="button"
              className={hasContent ? 'btn btn-secondary' : 'btn btn-primary'}
              disabled={!parsed.length}
              onClick={() => apply(parsed)}
            >
              {hasContent ? 'Replace list' : `Add ${parsed.length || ''}`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export default ListFieldEditor;
