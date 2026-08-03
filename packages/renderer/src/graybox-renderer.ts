import {
  type CameraState,
  createIsometricProjection,
  type Point2D,
  type ViewportSize,
  WORLD_CHUNK_SIZE_CELLS,
  WORLD_PROJECTION_CONFIG,
  type WorldPoint,
  worldToViewport,
} from '@pixel-city/domain';
import { Application, Graphics, TextureStyle } from 'pixi.js';

export interface GrayboxRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly viewport: ViewportSize;
  clientToViewport(clientX: number, clientY: number): Point2D;
  setCamera(camera: Readonly<CameraState>): void;
}

const projection = createIsometricProjection(WORLD_PROJECTION_CONFIG);
const visibleChunkRadius = 2;

function addWorldLine(
  graphics: Graphics,
  from: Readonly<WorldPoint>,
  to: Readonly<WorldPoint>,
  camera: Readonly<CameraState>,
  viewport: Readonly<ViewportSize>,
): void {
  const start = worldToViewport(from, camera, viewport, projection);
  const end = worldToViewport(to, camera, viewport, projection);
  graphics.moveTo(start.x, start.y).lineTo(end.x, end.y);
}

class PixiGrayboxRenderer implements GrayboxRenderer {
  readonly #app: Application;
  readonly #fineGrid = new Graphics();
  readonly #chunkGrid = new Graphics();
  readonly #focusCell = new Graphics();
  #camera: Readonly<CameraState>;

  constructor(app: Application, camera: Readonly<CameraState>) {
    this.#app = app;
    this.#camera = camera;
    this.#app.stage.addChild(this.#fineGrid, this.#chunkGrid, this.#focusCell);
    this.#app.renderer.on('resize', () => this.#redraw());
    this.#redraw();
  }

  get canvas(): HTMLCanvasElement {
    return this.#app.canvas;
  }

  get viewport(): ViewportSize {
    return { width: this.#app.screen.width, height: this.#app.screen.height };
  }

  clientToViewport(clientX: number, clientY: number): Point2D {
    const bounds = this.canvas.getBoundingClientRect();

    return {
      x: ((clientX - bounds.left) / bounds.width) * this.#app.screen.width,
      y: ((clientY - bounds.top) / bounds.height) * this.#app.screen.height,
    };
  }

  setCamera(camera: Readonly<CameraState>): void {
    this.#camera = camera;
    this.#redraw();
  }

  #redraw(): void {
    const viewport = this.viewport;
    const centerChunkX = Math.floor(this.#camera.target.x / WORLD_CHUNK_SIZE_CELLS);
    const centerChunkY = Math.floor(this.#camera.target.y / WORLD_CHUNK_SIZE_CELLS);
    const minimumX = (centerChunkX - visibleChunkRadius) * WORLD_CHUNK_SIZE_CELLS;
    const minimumY = (centerChunkY - visibleChunkRadius) * WORLD_CHUNK_SIZE_CELLS;
    const maximumX = (centerChunkX + visibleChunkRadius + 1) * WORLD_CHUNK_SIZE_CELLS;
    const maximumY = (centerChunkY + visibleChunkRadius + 1) * WORLD_CHUNK_SIZE_CELLS;

    this.#fineGrid.clear();
    this.#chunkGrid.clear();
    this.#focusCell.clear();

    for (let x = minimumX; x <= maximumX; x += 1) {
      const target = x % WORLD_CHUNK_SIZE_CELLS === 0 ? this.#chunkGrid : this.#fineGrid;
      addWorldLine(
        target,
        { x, y: minimumY, z: 0 },
        { x, y: maximumY, z: 0 },
        this.#camera,
        viewport,
      );
    }

    for (let y = minimumY; y <= maximumY; y += 1) {
      const target = y % WORLD_CHUNK_SIZE_CELLS === 0 ? this.#chunkGrid : this.#fineGrid;
      addWorldLine(
        target,
        { x: minimumX, y, z: 0 },
        { x: maximumX, y, z: 0 },
        this.#camera,
        viewport,
      );
    }

    this.#fineGrid.stroke({ color: '#29434d', alpha: 0.48, width: 1 });
    this.#chunkGrid.stroke({ color: '#51d6c2', alpha: 0.9, width: 2 });

    const cellX = Math.floor(this.#camera.target.x);
    const cellY = Math.floor(this.#camera.target.y);
    const corners = [
      worldToViewport({ x: cellX, y: cellY, z: 0 }, this.#camera, viewport, projection),
      worldToViewport({ x: cellX + 1, y: cellY, z: 0 }, this.#camera, viewport, projection),
      worldToViewport({ x: cellX + 1, y: cellY + 1, z: 0 }, this.#camera, viewport, projection),
      worldToViewport({ x: cellX, y: cellY + 1, z: 0 }, this.#camera, viewport, projection),
    ];

    this.#focusCell
      .poly(corners.flatMap(({ x, y }) => [x, y]))
      .fill({ color: '#f6c453', alpha: 0.3 })
      .stroke({ color: '#f6c453', alpha: 0.95, width: 2 });

    this.#app.renderer.render(this.#app.stage);
  }
}

export async function createGrayboxRenderer(
  host: HTMLElement,
  initialCamera: Readonly<CameraState>,
): Promise<GrayboxRenderer> {
  TextureStyle.defaultOptions.scaleMode = 'nearest';
  const app = new Application();

  await app.init({
    antialias: false,
    autoDensity: true,
    autoStart: false,
    background: '#101820',
    preference: 'webgl',
    resolution: Math.min(window.devicePixelRatio, 2),
    resizeTo: host,
  });

  app.canvas.setAttribute('aria-hidden', 'true');
  host.append(app.canvas);

  return new PixiGrayboxRenderer(app, initialCamera);
}
