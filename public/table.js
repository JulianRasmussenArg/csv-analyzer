import { setText } from './i18n.js';

// `columns` is [{ name, type }]; the type is optional.
export function fillTable(table, columns, rows) {
  const isNumber = columns.map(
    ({ type }, index) => type === 'number' || (!type && rows.some((row) => typeof row[index] === 'number')),
  );
  const cell = (tag, index, ...content) => {
    const element = document.createElement(tag);
    element.classList.toggle('number', isNumber[index]);
    element.append(...content);
    return element;
  };

  const head = document.createElement('thead');
  const headRow = head.appendChild(document.createElement('tr'));
  columns.forEach(({ name, type }, index) => {
    const header = cell('th', index, name);
    header.scope = 'col';
    if (type) {
      const typeLabel = document.createElement('span');
      setText(typeLabel, `type.${type}`);
      header.append(typeLabel);
    }
    headRow.append(header);
  });

  const body = document.createElement('tbody');
  for (const values of rows) {
    const row = body.appendChild(document.createElement('tr'));
    row.append(...values.map((value, index) => cell('td', index, String(value ?? '—'))));
  }
  table.replaceChildren(head, body);
}
