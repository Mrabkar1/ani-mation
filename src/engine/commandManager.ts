export interface ICommand {
  id: string;
  name: string;
  timestamp: number;
  execute: () => void;
  undo: () => void;
}

export class CommandManager {
  private undoStack: ICommand[] = [];
  private redoStack: ICommand[] = [];
  private maxStackSize: number = 60;
  private listeners: (() => void)[] = [];

  public execute(command: ICommand) {
    command.execute();
    this.undoStack.push(command);
    if (this.undoStack.length > this.maxStackSize) {
      this.undoStack.shift();
    }
    this.redoStack = []; // Clear redo stack on new action
    this.notify();
  }

  public undo(): boolean {
    const cmd = this.undoStack.pop();
    if (!cmd) return false;
    cmd.undo();
    this.redoStack.push(cmd);
    this.notify();
    return true;
  }

  public redo(): boolean {
    const cmd = this.redoStack.pop();
    if (!cmd) return false;
    cmd.execute();
    this.undoStack.push(cmd);
    this.notify();
    return true;
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public getUndoHistory(): { id: string; name: string; timestamp: number }[] {
    return this.undoStack.map((c) => ({ id: c.id, name: c.name, timestamp: c.timestamp })).reverse();
  }

  public getRedoHistory(): { id: string; name: string; timestamp: number }[] {
    return this.redoStack.map((c) => ({ id: c.id, name: c.name, timestamp: c.timestamp })).reverse();
  }

  public subscribe(listener: () => void) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private notify() {
    this.listeners.forEach((l) => l());
  }
}

export const commandManager = new CommandManager();
