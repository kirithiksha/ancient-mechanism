# Ancient Mechanism

Ancient Mechanism is a single-screen canvas puzzle game. Restore three temple mechanisms, avoid the moving wardens in the timed stage, and open the final exit.

## Run the game

The current playable copy is in `ancient-mechanism-main/`. From the repository root, start a local server:

```powershell
python -m http.server 4173 --directory ancient-mechanism-main
```

Then open <http://localhost:4173>. The VS Code task **Serve Ancient Mechanism** uses the same server command and targets this nested folder.

Python 3 must be installed and available as `python` to use the command or VS Code task. The task currently contains a machine-specific absolute path; update it if the repository is moved. No package installation or build step is required. The game can also be opened directly from `ancient-mechanism-main/index.html` if Python is unavailable, though a local server is recommended.

## Controls

Focus the game canvas with **Tab** before using the keyboard. Clicking a mechanism or an available action button also focuses it.

| Input | Action |
| --- | --- |
| **Arrow keys** | Select one of the three mechanisms |
| **Enter** or **Space** | Interact with the selected mechanism; continue to Level 2 after training; retry after timeout |
| **1**, **2**, **3** | Interact directly with the Gear, Dial, or Seal |
| **W**, **A**, **S**, **D** | Move around Level 2 |
| **R** | Retry Level 2 after time expires |
| **Mouse click** | Interact with a mechanism, continue to Level 2, or retry after timeout |

The canvas is keyboard-focusable and provides a live status announcement for game events and mechanism selection.

## Gameplay rules

- **Level 1 - Training Chamber:** Untimed. The Gear and Dial each start at position 1 of 4 and must be aligned to target position 3. Each interaction advances one position. The Seal is locked until both are restored.
- **Level 2 - Temple Gauntlet:** Starts with a fresh 60-second timer and resets the mechanisms. Restore the Gear, Dial, and Seal before time runs out.
- **Wardens:** Three blockers patrol fixed routes in Level 2. A collision returns the player to the spawn point and disables movement/interactions for 1.4 seconds. Restored mechanisms and score are preserved.
- **Score:** Each restored mechanism is worth 100 points, up to 300 per level. The score resets when Level 2 starts or is retried.
- **Completion and retry:** Restoring all three mechanisms opens the exit and stops the timer. If time expires, interactions stop; press **R**, **Enter**, or **Space**, or click **Retry Level 2** to restart with a fresh timer and no restored progress.

## Project structure

```text
.
|-- .vscode/
|   |-- tasks.json                 VS Code task for serving the nested game
|-- ancient-mechanism-main/
|   |-- index.html                 Canvas entry point and accessible live region
|   |-- game.jss                   Game state, rendering, controls, and progression
|   |-- style.css                  Page layout, responsive canvas, and focus styling
|-- index.html                     Separate root-level game copy
|-- game.jss                       Separate root-level game copy
|-- style.css                      Styles for the root-level game copy
|-- README.md
```

The repository contains two standalone copies. The VS Code serve task and the run instructions above target `ancient-mechanism-main/`, which is the enhanced playable copy. Its `.jss` file is JavaScript loaded directly by the HTML entry point.

## Validation

The nested game was exercised in a browser for both level transitions and completions, all three mechanisms, keyboard and pointer interaction, score changes, all four movement keys, blocker collision and progress preservation, the timer deadline, and keyboard/button retries. The timeout boundary was accelerated during testing rather than waiting a full minute. No browser script errors occurred. There is no automated test runner in the repository.
