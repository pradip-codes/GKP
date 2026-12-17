// Makes a KPI card act as a filter button: click / Enter / Space selects it.
export const kpiCardProps = (active, onSelect) => ({
  role: 'button',
  tabIndex: 0,
  'aria-pressed': Boolean(active),
  onClick: onSelect,
  onKeyDown: (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect();
    }
  }
});

// Spread last into the card style so the selected card is outlined.
export const kpiCardStyle = (active, color = '#0d9488') => ({
  cursor: 'pointer',
  outline: active ? `2px solid ${color}` : 'none'
});
