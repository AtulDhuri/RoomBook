import { BadRequestException } from "@nestjs/common";

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE = 100_000;

export interface PaginationRequest {
  readonly page: number;
  readonly pageSize: number;
}

export interface PaginationViewModel {
  readonly label: string;
  readonly currentPage: number;
  readonly totalPages: number;
  readonly totalItems: number;
  readonly fromItem: number;
  readonly toItem: number;
  readonly previousHref: string | null;
  readonly nextHref: string | null;
}

export interface PaginatedItems<T> {
  readonly items: readonly T[];
  readonly pagination: PaginationViewModel;
}

function pageValue(value: unknown, name: string): number {
  if (value === undefined || value === "") return 1;
  if (
    typeof value !== "string" ||
    !/^[1-9][0-9]*$/.test(value) ||
    !Number.isSafeInteger(Number(value)) ||
    Number(value) > MAX_PAGE
  ) {
    throw new BadRequestException(`${name} must be a positive whole number.`);
  }
  return Number(value);
}

export function parsePagination(
  query: Readonly<Record<string, unknown>>,
  pageParam = "page",
  pageSize = DEFAULT_PAGE_SIZE,
): PaginationRequest {
  return Object.freeze({
    page: pageValue(query[pageParam], pageParam),
    pageSize,
  });
}

export function withoutPagination(
  query: Readonly<Record<string, unknown>>,
  ...pageParams: readonly string[]
): Record<string, unknown> {
  const omitted = new Set(pageParams);
  return Object.fromEntries(
    Object.entries(query).filter(([name]) => !omitted.has(name)),
  );
}

function href(
  basePath: string,
  query: Readonly<Record<string, unknown>>,
  pageParam: string,
  page: number,
): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (typeof value === "string" && value !== "" && name !== pageParam) {
      params.set(name, value);
    }
  }
  if (page > 1) params.set(pageParam, String(page));
  const encoded = params.toString();
  return encoded === "" ? basePath : `${basePath}?${encoded}`;
}

export function paginate<T>(
  values: readonly T[],
  request: PaginationRequest,
  options: {
    readonly basePath: string;
    readonly query?: Readonly<Record<string, unknown>>;
    readonly pageParam?: string;
    readonly label: string;
  },
): PaginatedItems<T> {
  const totalItems = values.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / request.pageSize));
  const currentPage = Math.min(request.page, totalPages);
  const offset = (currentPage - 1) * request.pageSize;
  const items = values.slice(offset, offset + request.pageSize);
  const pageParam = options.pageParam ?? "page";
  const query = options.query ?? {};

  return Object.freeze({
    items: Object.freeze(items),
    pagination: Object.freeze({
      label: options.label,
      currentPage,
      totalPages,
      totalItems,
      fromItem: totalItems === 0 ? 0 : offset + 1,
      toItem: offset + items.length,
      previousHref:
        currentPage > 1
          ? href(options.basePath, query, pageParam, currentPage - 1)
          : null,
      nextHref:
        currentPage < totalPages
          ? href(options.basePath, query, pageParam, currentPage + 1)
          : null,
    }),
  });
}
