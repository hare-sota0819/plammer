/** The databases of the workspaces, by the names electron/spaces.cjs gives them. */
export type Disk = {
  names(): string[];
  remove(name: string): void;
  /** Keeps the list of workspaces, a text. */
  keep(list: string): void;
};
export function configure(disk: Disk, list?: string): void;
