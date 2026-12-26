'use client';

import {
  Children,
  cloneElement,
  isValidElement,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Search } from 'lucide-react';

type DataTableProps = {
  children: ReactNode;
  initialPageSize?: number;
  searchPlaceholder?: string;
};

type ElementWithChildren = ReactElement<{ children?: ReactNode; [key: string]: any }>;

function nodeText(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join(' ');
  if (isValidElement(node)) {
    const element = node as ElementWithChildren;
    const className = String(element.props.className ?? '');
    if (className.split(/\s+/).includes('actions') || element.type === 'button') return '';
    return nodeText(element.props.children);
  }
  return '';
}

function compareText(a: string, b: string): number {
  const clean = (value: string) => value.replace(/[\s,]/g, '').replace(/[^\d.-]/g, '');
  const numericA = clean(a);
  const numericB = clean(b);
  const isNumericA = numericA !== '' && /^-?\d+(\.\d+)?$/.test(numericA);
  const isNumericB = numericB !== '' && /^-?\d+(\.\d+)?$/.test(numericB);
  if (isNumericA && isNumericB) return Number(numericA) - Number(numericB);
  return new Intl.Collator('id', { numeric: true, sensitivity: 'base' }).compare(a, b);
}

export function DataTable({
  children,
  initialPageSize = 10,
  searchPlaceholder = 'Cari di tabel…',
}: DataTableProps) {
  const [search, setSearch] = useState('');
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [page, setPage] = useState(0);
  const [sortColumn, setSortColumn] = useState<number | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const childNodes = Children.toArray(children);
  const tableIndex = childNodes.findIndex((child) => isValidElement(child) && child.type === 'table');
  if (tableIndex < 0) return <>{children}</>;

  const table = childNodes[tableIndex] as ElementWithChildren;
  const tableChildren = Children.toArray(table.props.children);
  const tbodyIndex = tableChildren.findIndex((child) => isValidElement(child) && child.type === 'tbody');
  if (tbodyIndex < 0) return <>{children}</>;

  const tbody = tableChildren[tbodyIndex] as ElementWithChildren;
  const allRows = Children.toArray(tbody.props.children).filter(isValidElement) as ElementWithChildren[];
  const needle = search.trim().toLocaleLowerCase('id-ID');
  const matchingRows = needle
    ? allRows.filter((row) => nodeText(row).toLocaleLowerCase('id-ID').includes(needle))
    : allRows;
  const filteredRows = sortColumn === null
    ? matchingRows
    : [...matchingRows].sort((a, b) => {
        const cellsA = Children.toArray(a.props.children);
        const cellsB = Children.toArray(b.props.children);
        const left = nodeText(cellsA[sortColumn] ?? null);
        const right = nodeText(cellsB[sortColumn] ?? null);
        return compareText(left, right) * (sortDirection === 'asc' ? 1 : -1);
      });

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const visibleRows = filteredRows.slice(safePage * pageSize, (safePage + 1) * pageSize);
  const first = filteredRows.length ? safePage * pageSize + 1 : 0;
  const last = Math.min((safePage + 1) * pageSize, filteredRows.length);

  const toggleSort = (column: number) => {
    if (sortColumn === column) setSortDirection((direction) => direction === 'asc' ? 'desc' : 'asc');
    else { setSortColumn(column); setSortDirection('asc'); }
    setPage(0);
  };

  const headerChildren = tableChildren.map((section) => {
    if (!isValidElement(section) || section.type !== 'thead') return section;
    const head = section as ElementWithChildren;
    const rows = Children.map(head.props.children, (row) => {
      if (!isValidElement(row)) return row;
      const headRow = row as ElementWithChildren;
      let column = 0;
      const cells = Children.map(headRow.props.children, (cell) => {
        if (!isValidElement(cell) || cell.type !== 'th') return cell;
        const th = cell as ElementWithChildren;
        const thisColumn = column++;
        const title = nodeText(th.props.children);
        const sortable = title.trim().toLocaleLowerCase('id-ID') !== 'aksi';
        const active = sortColumn === thisColumn;
        return cloneElement(th, {
          className: `${th.props.className ?? ''} datatable-sortable${sortable ? '' : ' datatable-unsortable'}`.trim(),
          title: sortable ? `Urutkan berdasarkan ${title}` : undefined,
          'aria-sort': active ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none',
          onClick: sortable ? () => toggleSort(thisColumn) : undefined,
          children: <span className="datatable-heading"><span>{th.props.children}</span><span className="datatable-sort-mark">{active ? (sortDirection === 'asc' ? '▲' : '▼') : sortable ? '↕' : ''}</span></span>,
        });
      });
      return cloneElement(headRow, {}, cells);
    });
    return cloneElement(head, {}, rows);
  });

  const enhancedChildren = headerChildren.map((section, index) => {
    if (index !== tbodyIndex || !isValidElement(section)) return section;
    return cloneElement(section as ElementWithChildren, {}, visibleRows);
  });
  const renderedTable = cloneElement(table, {
    className: `${table.props.className ?? ''} datatable-table`.trim(),
  }, enhancedChildren);
  const remainingChildren = childNodes.filter((_, index) => index !== tableIndex);

  return (
    <div className="datatable">
      <div className="datatable-toolbar">
        <label className="datatable-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={search}
            placeholder={searchPlaceholder}
            aria-label="Cari data pada tabel"
            onChange={(event) => { setSearch(event.target.value); setPage(0); }}
          />
        </label>
        <label className="datatable-page-size">
          <span>Baris per halaman</span>
          <select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(0); }}>
            {[10, 25, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
      </div>
      <div className="datatable-scroll">
        {renderedTable}
        {remainingChildren}
      </div>
      <div className="datatable-footer">
        <span className="datatable-count">Menampilkan {first}–{last} dari {filteredRows.length} baris</span>
        <div className="datatable-pagination" aria-label="Navigasi halaman tabel">
          <button type="button" aria-label="Halaman pertama" title="Halaman pertama" disabled={safePage === 0} onClick={() => setPage(0)}><ChevronsLeft size={16} /></button>
          <button type="button" aria-label="Halaman sebelumnya" title="Halaman sebelumnya" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}><ChevronLeft size={16} /></button>
          <span>Halaman <b>{safePage + 1}</b> dari <b>{pageCount}</b></span>
          <button type="button" aria-label="Halaman berikutnya" title="Halaman berikutnya" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}><ChevronRight size={16} /></button>
          <button type="button" aria-label="Halaman terakhir" title="Halaman terakhir" disabled={safePage >= pageCount - 1} onClick={() => setPage(pageCount - 1)}><ChevronsRight size={16} /></button>
        </div>
      </div>
    </div>
  );
}
