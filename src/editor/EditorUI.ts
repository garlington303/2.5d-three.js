// ============================================================================
// LEVEL EDITOR - UI SYSTEM
// ============================================================================
// Pure DOM-based UI - no framework dependencies
// ============================================================================

import { EditorCore } from './EditorCore';
import { ThreeAdapter } from './ThreeAdapter';
import { 
  EntityType, 
  EditorTool, 
  Entity,
  LightEntity,
  PropEntity,
  EnemySpawnEntity,
  TriggerEntity,
  ModelCatalogEntry 
} from './types';

/**
 * Editor UI - Pure DOM implementation
 */
export class EditorUI {
  private core: EditorCore;
  private adapter: ThreeAdapter;
  
  // UI Elements
  private container: HTMLElement;
  private toolbar: HTMLElement;
  private sidebar: HTMLElement;
  private propertiesPanel: HTMLElement;
  private catalogPanel: HTMLElement;
  private statusBar: HTMLElement;
  
  // File input (hidden)
  private fileInput: HTMLInputElement;
  private levelFileInput: HTMLInputElement;
  
  // State
  private isVisible = false;

  constructor(core: EditorCore, adapter: ThreeAdapter) {
    this.core = core;
    this.adapter = adapter;
    
    // Create main container
    this.container = this.createElement('div', 'editor-container');
    this.container.style.display = 'none';
    
    // Create UI sections
    this.toolbar = this.createToolbar();
    this.sidebar = this.createSidebar();
    this.propertiesPanel = this.createPropertiesPanel();
    this.catalogPanel = this.createCatalogPanel();
    this.statusBar = this.createStatusBar();
    
    // Hidden file inputs
    this.fileInput = this.createFileInput();
    this.levelFileInput = this.createLevelFileInput();
    
    // Assemble UI
    this.container.appendChild(this.toolbar);
    this.container.appendChild(this.sidebar);
    this.container.appendChild(this.propertiesPanel);
    this.container.appendChild(this.statusBar);
    
    document.body.appendChild(this.container);
    
    // Subscribe to core events
    this.subscribeToEvents();
    
    // Inject styles
    this.injectStyles();
  }

  // ===========================================================================
  // UI CREATION
  // ===========================================================================

  private createElement<K extends keyof HTMLElementTagNameMap>(
    tag: K, 
    className?: string,
    innerHTML?: string
  ): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (innerHTML) el.innerHTML = innerHTML;
    return el;
  }

  private createToolbar(): HTMLElement {
    const toolbar = this.createElement('div', 'editor-toolbar');
    
    // File section
    const fileGroup = this.createElement('div', 'toolbar-group');
    fileGroup.appendChild(this.createButton('📁 New', () => this.newLevel()));
    fileGroup.appendChild(this.createButton('📂 Open', () => this.openLevel()));
    fileGroup.appendChild(this.createButton('💾 Save', () => this.saveLevel()));
    fileGroup.appendChild(this.createButton('📥 Import OBJ', () => this.importModel()));
    toolbar.appendChild(fileGroup);
    
    // Separator
    toolbar.appendChild(this.createElement('div', 'toolbar-separator'));
    
    // Tool section
    const toolGroup = this.createElement('div', 'toolbar-group');
    toolGroup.appendChild(this.createToolButton('select', '🖱️', 'Select (Q)'));
    toolGroup.appendChild(this.createToolButton('place', '➕', 'Place (P)'));
    toolGroup.appendChild(this.createToolButton('delete', '🗑️', 'Delete'));
    toolbar.appendChild(toolGroup);
    
    // Separator
    toolbar.appendChild(this.createElement('div', 'toolbar-separator'));
    
    // Transform section
    const transformGroup = this.createElement('div', 'toolbar-group');
    transformGroup.appendChild(this.createButton('↔️ Move (W)', () => (this.adapter as any).transformControls?.setMode('translate')));
    transformGroup.appendChild(this.createButton('🔄 Rotate (E)', () => (this.adapter as any).transformControls?.setMode('rotate')));
    transformGroup.appendChild(this.createButton('📐 Scale (R)', () => (this.adapter as any).transformControls?.setMode('scale')));
    toolbar.appendChild(transformGroup);
    
    // Separator
    toolbar.appendChild(this.createElement('div', 'toolbar-separator'));
    
    // Edit section
    const editGroup = this.createElement('div', 'toolbar-group');
    editGroup.appendChild(this.createButton('↩️ Undo', () => this.core.undo(), 'undo-btn'));
    editGroup.appendChild(this.createButton('↪️ Redo', () => this.core.redo(), 'redo-btn'));
    editGroup.appendChild(this.createButton('📋 Duplicate', () => this.core.duplicateSelected()));
    toolbar.appendChild(editGroup);
    
    // Separator
    toolbar.appendChild(this.createElement('div', 'toolbar-separator'));
    
    // View section
    const viewGroup = this.createElement('div', 'toolbar-group');
    viewGroup.appendChild(this.createToggleButton('Grid (G)', 
      () => this.core.getState().showGrid,
      (val) => {
        this.core.setShowGrid(val);
        (this.adapter as any).gridHelper.visible = val;
      }
    ));
    viewGroup.appendChild(this.createToggleButton('Helpers (H)',
      () => this.core.getState().showHelpers,
      (val) => this.core.setShowHelpers(val)
    ));
    toolbar.appendChild(viewGroup);
    
    // Close button
    const closeBtn = this.createButton('❌ Close Editor', () => this.hide());
    closeBtn.style.marginLeft = 'auto';
    toolbar.appendChild(closeBtn);
    
    return toolbar;
  }

  private createSidebar(): HTMLElement {
    const sidebar = this.createElement('div', 'editor-sidebar');
    
    // Entity type buttons
    const title = this.createElement('div', 'sidebar-title', 'Place Entity');
    sidebar.appendChild(title);
    
    const entityTypes: { type: EntityType; icon: string; label: string }[] = [
      { type: 'prop', icon: '📦', label: 'Prop' },
      { type: 'light', icon: '💡', label: 'Light' },
      { type: 'player_spawn', icon: '🧍', label: 'Player Spawn' },
      { type: 'enemy_spawn', icon: '👾', label: 'Enemy Spawn' },
      { type: 'trigger', icon: '⚡', label: 'Trigger' },
      { type: 'waypoint', icon: '📍', label: 'Waypoint' }
    ];
    
    for (const { type, icon, label } of entityTypes) {
      const btn = this.createButton(`${icon} ${label}`, () => {
        this.core.setTool('place');
        this.core.setPlacementType(type);
        this.updateToolButtons();
        
        // Show catalog for props
        if (type === 'prop') {
          this.showCatalog();
        } else {
          this.hideCatalog();
        }
      });
      btn.dataset.entityType = type;
      btn.classList.add('entity-type-btn');
      sidebar.appendChild(btn);
    }
    
    // Grid settings
    sidebar.appendChild(this.createElement('div', 'sidebar-title', 'Grid'));
    
    const gridRow = this.createElement('div', 'sidebar-row');
    const gridLabel = this.createElement('label', '', 'Size:');
    const gridInput = this.createElement('input') as HTMLInputElement;
    gridInput.type = 'number';
    gridInput.min = '0.1';
    gridInput.step = '0.1';
    gridInput.value = '1';
    gridInput.addEventListener('change', () => {
      this.core.setGridSize(parseFloat(gridInput.value));
    });
    gridRow.appendChild(gridLabel);
    gridRow.appendChild(gridInput);
    sidebar.appendChild(gridRow);
    
    const snapRow = this.createElement('div', 'sidebar-row');
    const snapCheck = this.createElement('input') as HTMLInputElement;
    snapCheck.type = 'checkbox';
    snapCheck.id = 'snap-to-grid';
    snapCheck.checked = true;
    snapCheck.addEventListener('change', () => {
      this.core.setSnapToGrid(snapCheck.checked);
    });
    const snapLabel = this.createElement('label', '', 'Snap to Grid');
    snapLabel.htmlFor = 'snap-to-grid';
    snapRow.appendChild(snapCheck);
    snapRow.appendChild(snapLabel);
    sidebar.appendChild(snapRow);
    
    return sidebar;
  }

  private createPropertiesPanel(): HTMLElement {
    const panel = this.createElement('div', 'editor-properties');
    panel.innerHTML = `
      <div class="properties-title">Properties</div>
      <div class="properties-content">
        <p class="no-selection">No entity selected</p>
      </div>
    `;
    return panel;
  }

  private createCatalogPanel(): HTMLElement {
    const panel = this.createElement('div', 'editor-catalog');
    panel.innerHTML = `
      <div class="catalog-title">Model Catalog</div>
      <div class="catalog-content"></div>
    `;
    panel.style.display = 'none';
    this.container.appendChild(panel);
    return panel;
  }

  private createStatusBar(): HTMLElement {
    const bar = this.createElement('div', 'editor-statusbar');
    bar.innerHTML = `
      <span class="status-text">Ready</span>
      <span class="status-position">X: 0 Y: 0 Z: 0</span>
      <span class="status-entities">Entities: 0</span>
    `;
    return bar;
  }

  private createButton(text: string, onClick: () => void, className?: string): HTMLButtonElement {
    const btn = this.createElement('button', `editor-btn ${className || ''}`);
    btn.innerHTML = text;
    btn.addEventListener('click', onClick);
    return btn;
  }

  private createToolButton(tool: EditorTool, icon: string, tooltip: string): HTMLButtonElement {
    const btn = this.createButton(icon, () => {
      this.core.setTool(tool);
      this.updateToolButtons();
    });
    btn.title = tooltip;
    btn.dataset.tool = tool;
    btn.classList.add('tool-btn');
    return btn;
  }

  private createToggleButton(
    label: string, 
    getValue: () => boolean, 
    setValue: (val: boolean) => void
  ): HTMLButtonElement {
    const btn = this.createElement('button', 'editor-btn toggle-btn');
    btn.innerHTML = label;
    btn.classList.toggle('active', getValue());
    btn.addEventListener('click', () => {
      const newVal = !getValue();
      setValue(newVal);
      btn.classList.toggle('active', newVal);
    });
    return btn;
  }

  private createFileInput(): HTMLInputElement {
    const input = this.createElement('input') as HTMLInputElement;
    input.type = 'file';
    input.accept = '.obj,.glb,.gltf';
    input.style.display = 'none';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (file) {
        const ext = file.name.toLowerCase().split('.').pop();
        if (ext === 'obj') {
          await this.adapter.importOBJ(file);
        } else if (ext === 'glb' || ext === 'gltf') {
          await this.adapter.importGLB(file);
        }
        this.updateStatus(`Imported: ${file.name}`);
      }
      input.value = '';
    });
    document.body.appendChild(input);
    return input;
  }

  private createLevelFileInput(): HTMLInputElement {
    const input = this.createElement('input') as HTMLInputElement;
    input.type = 'file';
    input.accept = '.json';
    input.style.display = 'none';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (file) {
        const text = await file.text();
        try {
          const data = JSON.parse(text);
          this.core.loadLevel(data);
          this.updateStatus(`Loaded: ${file.name}`);
        } catch (e) {
          this.updateStatus(`Error loading level: ${e}`);
        }
      }
      input.value = '';
    });
    document.body.appendChild(input);
    return input;
  }

  // ===========================================================================
  // PROPERTIES PANEL
  // ===========================================================================

  private updatePropertiesPanel(): void {
    const content = this.propertiesPanel.querySelector('.properties-content') as HTMLElement;
    if (!content) return;
    
    const selected = this.core.getSelectedEntities();
    
    if (selected.length === 0) {
      content.innerHTML = '<p class="no-selection">No entity selected</p>';
      return;
    }
    
    if (selected.length > 1) {
      content.innerHTML = `<p class="multi-selection">${selected.length} entities selected</p>`;
      return;
    }
    
    const entity = selected[0];
    content.innerHTML = '';
    
    // Common properties
    content.appendChild(this.createPropertyRow('Name', 'text', entity.name, (val: string) => {
      this.core.updateEntity(entity.id, { name: val });
    }));
    
    content.appendChild(this.createPropertyRow('Position X', 'number', entity.position.x, (val: string) => {
      this.core.updateEntity(entity.id, { position: { ...entity.position, x: parseFloat(val) } });
    }));
    content.appendChild(this.createPropertyRow('Position Y', 'number', entity.position.y, (val: string) => {
      this.core.updateEntity(entity.id, { position: { ...entity.position, y: parseFloat(val) } });
    }));
    content.appendChild(this.createPropertyRow('Position Z', 'number', entity.position.z, (val: string) => {
      this.core.updateEntity(entity.id, { position: { ...entity.position, z: parseFloat(val) } });
    }));
    
    // Type-specific properties
    switch (entity.type) {
      case 'light':
        this.addLightProperties(content, entity as LightEntity);
        break;
      case 'prop':
        this.addPropProperties(content, entity as PropEntity);
        break;
      case 'enemy_spawn':
        this.addEnemySpawnProperties(content, entity as EnemySpawnEntity);
        break;
      case 'trigger':
        this.addTriggerProperties(content, entity as TriggerEntity);
        break;
    }
    
    // Visible/Locked toggles
    content.appendChild(this.createPropertyRow('Visible', 'checkbox', entity.visible, (val: boolean) => {
      this.core.updateEntity(entity.id, { visible: val });
    }));
    content.appendChild(this.createPropertyRow('Locked', 'checkbox', entity.locked, (val: boolean) => {
      this.core.updateEntity(entity.id, { locked: val });
    }));
  }

  private createPropertyRow(
    label: string, 
    type: 'text' | 'number' | 'checkbox' | 'color' | 'select',
    value: any,
    onChange: (value: any) => void,
    options?: { value: string; label: string }[]
  ): HTMLElement {
    const row = this.createElement('div', 'property-row');
    
    const labelEl = this.createElement('label', 'property-label', label);
    row.appendChild(labelEl);
    
    let input: HTMLInputElement | HTMLSelectElement;
    
    if (type === 'select' && options) {
      input = this.createElement('select') as HTMLSelectElement;
      for (const opt of options) {
        const optEl = this.createElement('option');
        optEl.value = opt.value;
        optEl.textContent = opt.label;
        if (opt.value === value) optEl.selected = true;
        input.appendChild(optEl);
      }
    } else {
      input = this.createElement('input') as HTMLInputElement;
      input.type = type;
      if (type === 'checkbox') {
        input.checked = value;
      } else if (type === 'color') {
        input.value = this.rgbToHex(value);
      } else {
        input.value = value;
      }
    }
    
    input.className = 'property-input';
    input.addEventListener('change', () => {
      if (type === 'checkbox') {
        onChange((input as HTMLInputElement).checked);
      } else if (type === 'color') {
        onChange(this.hexToRgb(input.value));
      } else {
        onChange(input.value);
      }
    });
    
    row.appendChild(input);
    return row;
  }

  private addLightProperties(content: HTMLElement, entity: LightEntity): void {
    content.appendChild(this.createPropertyRow('Light Type', 'select', entity.config.type, (val: string) => {
      this.core.updateEntity(entity.id, { 
        config: { ...entity.config, type: val as any } 
      } as any);
    }, [
      { value: 'point', label: 'Point' },
      { value: 'spot', label: 'Spot' },
      { value: 'directional', label: 'Directional' }
    ]));
    
    content.appendChild(this.createPropertyRow('Color', 'color', entity.config.color, (val: any) => {
      this.core.updateEntity(entity.id, { 
        config: { ...entity.config, color: val } 
      } as any);
    }));
    
    content.appendChild(this.createPropertyRow('Intensity', 'number', entity.config.intensity, (val: string) => {
      this.core.updateEntity(entity.id, { 
        config: { ...entity.config, intensity: parseFloat(val) } 
      } as any);
    }));
    
    content.appendChild(this.createPropertyRow('Range', 'number', entity.config.range, (val: string) => {
      this.core.updateEntity(entity.id, { 
        config: { ...entity.config, range: parseFloat(val) } 
      } as any);
    }));
    
    content.appendChild(this.createPropertyRow('Cast Shadow', 'checkbox', entity.config.castShadow, (val: boolean) => {
      this.core.updateEntity(entity.id, { 
        config: { ...entity.config, castShadow: val } 
      } as any);
    }));
  }

  private addPropProperties(content: HTMLElement, entity: PropEntity): void {
    content.appendChild(this.createPropertyRow('Model Path', 'text', entity.modelPath, (val: string) => {
      this.core.updateEntity(entity.id, { modelPath: val } as any);
    }));
    
    content.appendChild(this.createPropertyRow('Cast Shadow', 'checkbox', entity.castShadow, (val: boolean) => {
      this.core.updateEntity(entity.id, { castShadow: val } as any);
    }));
    
    content.appendChild(this.createPropertyRow('Receive Shadow', 'checkbox', entity.receiveShadow, (val: boolean) => {
      this.core.updateEntity(entity.id, { receiveShadow: val } as any);
    }));
  }

  private addEnemySpawnProperties(content: HTMLElement, entity: EnemySpawnEntity): void {
    content.appendChild(this.createPropertyRow('Enemy Type', 'text', entity.config.enemyType, (val: string) => {
      this.core.updateEntity(entity.id, { 
        config: { ...entity.config, enemyType: val } 
      } as any);
    }));
    
    content.appendChild(this.createPropertyRow('Count', 'number', entity.config.count, (val: string) => {
      this.core.updateEntity(entity.id, { 
        config: { ...entity.config, count: parseInt(val) } 
      } as any);
    }));
    
    content.appendChild(this.createPropertyRow('Respawn', 'checkbox', entity.config.respawn, (val: boolean) => {
      this.core.updateEntity(entity.id, { 
        config: { ...entity.config, respawn: val } 
      } as any);
    }));
    
    content.appendChild(this.createPropertyRow('Respawn Delay', 'number', entity.config.respawnDelay, (val: string) => {
      this.core.updateEntity(entity.id, { 
        config: { ...entity.config, respawnDelay: parseFloat(val) } 
      } as any);
    }));
  }

  private addTriggerProperties(content: HTMLElement, entity: TriggerEntity): void {
    content.appendChild(this.createPropertyRow('Shape', 'select', entity.config.shape, (val: string) => {
      this.core.updateEntity(entity.id, { 
        config: { ...entity.config, shape: val as any } 
      } as any);
    }, [
      { value: 'box', label: 'Box' },
      { value: 'sphere', label: 'Sphere' }
    ]));
    
    content.appendChild(this.createPropertyRow('Event', 'text', entity.config.event, (val: string) => {
      this.core.updateEntity(entity.id, { 
        config: { ...entity.config, event: val } 
      } as any);
    }));
    
    content.appendChild(this.createPropertyRow('One Shot', 'checkbox', entity.config.oneShot, (val: boolean) => {
      this.core.updateEntity(entity.id, { 
        config: { ...entity.config, oneShot: val } 
      } as any);
    }));

    content.appendChild(this.createPropertyRow('Size X', 'number', entity.config.size.x, (val: string) => {
      this.core.updateEntity(entity.id, { 
        config: { ...entity.config, size: { ...entity.config.size, x: parseFloat(val) } } 
      } as any);
    }));
    content.appendChild(this.createPropertyRow('Size Y', 'number', entity.config.size.y, (val: string) => {
      this.core.updateEntity(entity.id, { 
        config: { ...entity.config, size: { ...entity.config.size, y: parseFloat(val) } } 
      } as any);
    }));
    content.appendChild(this.createPropertyRow('Size Z', 'number', entity.config.size.z, (val: string) => {
      this.core.updateEntity(entity.id, { 
        config: { ...entity.config, size: { ...entity.config.size, z: parseFloat(val) } } 
      } as any);
    }));
  }

  // ===========================================================================
  // CATALOG
  // ===========================================================================

  private showCatalog(): void {
    this.catalogPanel.style.display = 'block';
    this.updateCatalog();
  }

  private hideCatalog(): void {
    this.catalogPanel.style.display = 'none';
  }

  private updateCatalog(): void {
    const content = this.catalogPanel.querySelector('.catalog-content') as HTMLElement;
    if (!content) return;
    
    const catalog = this.core.getModelCatalog();
    
    content.innerHTML = '';
    
    if (catalog.models.length === 0) {
      content.innerHTML = '<p class="no-models">No models. Use Import OBJ to add models.</p>';
      return;
    }
    
    for (const category of catalog.categories) {
      const models = this.core.getModelsByCategory(category);
      if (models.length === 0) continue;
      
      const catHeader = this.createElement('div', 'catalog-category', category);
      content.appendChild(catHeader);
      
      const grid = this.createElement('div', 'catalog-grid');
      for (const model of models) {
        const item = this.createCatalogItem(model);
        grid.appendChild(item);
      }
      content.appendChild(grid);
    }
  }

  private createCatalogItem(model: ModelCatalogEntry): HTMLElement {
    const item = this.createElement('div', 'catalog-item');
    item.innerHTML = `
      <div class="catalog-item-icon">📦</div>
      <div class="catalog-item-name">${model.name}</div>
    `;
    item.addEventListener('click', () => {
      this.core.setPlacementType('prop', model.path);
      this.updateStatus(`Selected: ${model.name}`);
      
      // Highlight selected
      this.catalogPanel.querySelectorAll('.catalog-item').forEach(el => {
        el.classList.remove('selected');
      });
      item.classList.add('selected');
    });
    return item;
  }

  // ===========================================================================
  // FILE OPERATIONS
  // ===========================================================================

  private newLevel(): void {
    if (confirm('Create new level? Unsaved changes will be lost.')) {
      this.core.loadLevel(this.core.createEmptyLevel());
      this.updateStatus('New level created');
    }
  }

  private openLevel(): void {
    this.levelFileInput.click();
  }

  private saveLevel(): void {
    const json = this.core.exportLevel();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = `${this.core.getLevelData().name.replace(/\s+/g, '_')}.json`;
    a.click();
    
    URL.revokeObjectURL(url);
    this.updateStatus('Level saved');
  }

  private importModel(): void {
    this.fileInput.click();
  }

  // ===========================================================================
  // EVENT SUBSCRIPTIONS
  // ===========================================================================

  private subscribeToEvents(): void {
    this.core.on('entity-selected', () => this.updatePropertiesPanel());
    this.core.on('entity-deselected', () => this.updatePropertiesPanel());
    this.core.on('entity-modified', () => this.updatePropertiesPanel());
    this.core.on('entity-created', () => this.updateEntityCount());
    this.core.on('entity-deleted', () => {
      this.updatePropertiesPanel();
      this.updateEntityCount();
    });
    this.core.on('level-loaded', () => {
      this.updateEntityCount();
      this.updateStatus('Level loaded');
    });
    this.core.on('undo', () => {
      this.updatePropertiesPanel();
      this.updateEntityCount();
      this.updateUndoRedoButtons();
    });
    this.core.on('redo', () => {
      this.updatePropertiesPanel();
      this.updateEntityCount();
      this.updateUndoRedoButtons();
    });
  }

  // ===========================================================================
  // UI UPDATES
  // ===========================================================================

  private updateToolButtons(): void {
    const currentTool = this.core.getState().currentTool;
    this.toolbar.querySelectorAll('.tool-btn').forEach(btn => {
      btn.classList.toggle('active', (btn as HTMLElement).dataset.tool === currentTool);
    });
  }

  private updateUndoRedoButtons(): void {
    const undoBtn = this.toolbar.querySelector('.undo-btn') as HTMLButtonElement;
    const redoBtn = this.toolbar.querySelector('.redo-btn') as HTMLButtonElement;
    
    if (undoBtn) undoBtn.disabled = !this.core.canUndo();
    if (redoBtn) redoBtn.disabled = !this.core.canRedo();
  }

  private updateStatus(text: string): void {
    const statusText = this.statusBar.querySelector('.status-text');
    if (statusText) statusText.textContent = text;
  }

  private updateEntityCount(): void {
    const countEl = this.statusBar.querySelector('.status-entities');
    if (countEl) countEl.textContent = `Entities: ${this.core.getEntities().length}`;
  }

  // ===========================================================================
  // VISIBILITY
  // ===========================================================================

  show(): void {
    this.container.style.display = 'block';
    this.isVisible = true;
    this.adapter.enable();
    this.updateEntityCount();
    this.updateUndoRedoButtons();
  }

  hide(): void {
    this.container.style.display = 'none';
    this.isVisible = false;
    this.adapter.disable();
  }

  toggle(): void {
    if (this.isVisible) {
      this.hide();
    } else {
      this.show();
    }
  }

  getIsVisible(): boolean {
    return this.isVisible;
  }

  // ===========================================================================
  // HELPERS
  // ===========================================================================

  private rgbToHex(rgb: { r: number; g: number; b: number }): string {
    const r = Math.round(rgb.r).toString(16).padStart(2, '0');
    const g = Math.round(rgb.g).toString(16).padStart(2, '0');
    const b = Math.round(rgb.b).toString(16).padStart(2, '0');
    return `#${r}${g}${b}`;
  }

  private hexToRgb(hex: string): { r: number; g: number; b: number } {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? {
      r: parseInt(result[1], 16),
      g: parseInt(result[2], 16),
      b: parseInt(result[3], 16)
    } : { r: 255, g: 255, b: 255 };
  }

  // ===========================================================================
  // STYLES
  // ===========================================================================

  private injectStyles(): void {
    const style = document.createElement('style');
    style.textContent = `
      .editor-container {
        position: fixed;
        top: 0;
        left: 0;
        right: 0;
        bottom: 0;
        pointer-events: none;
        z-index: 10000;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        font-size: 13px;
      }
      
      .editor-container > * {
        pointer-events: auto;
      }
      
      .editor-toolbar {
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        height: 40px;
        background: linear-gradient(to bottom, #3a3a4a, #2a2a3a);
        border-bottom: 1px solid #1a1a2a;
        display: flex;
        align-items: center;
        padding: 0 8px;
        gap: 4px;
      }
      
      .toolbar-group {
        display: flex;
        gap: 2px;
      }
      
      .toolbar-separator {
        width: 1px;
        height: 24px;
        background: #555;
        margin: 0 8px;
      }
      
      .editor-btn {
        background: linear-gradient(to bottom, #4a4a5a, #3a3a4a);
        border: 1px solid #2a2a3a;
        border-radius: 4px;
        color: #ddd;
        padding: 4px 10px;
        cursor: pointer;
        font-size: 12px;
        transition: all 0.15s;
      }
      
      .editor-btn:hover {
        background: linear-gradient(to bottom, #5a5a6a, #4a4a5a);
        color: #fff;
      }
      
      .editor-btn:active {
        background: linear-gradient(to bottom, #3a3a4a, #4a4a5a);
      }
      
      .editor-btn.active {
        background: linear-gradient(to bottom, #4a7a4a, #3a6a3a);
        border-color: #5a8a5a;
      }
      
      .editor-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      
      .toggle-btn.active {
        background: linear-gradient(to bottom, #4a6a8a, #3a5a7a);
        border-color: #5a7a9a;
      }
      
      .editor-sidebar {
        position: absolute;
        top: 50px;
        left: 10px;
        width: 160px;
        background: rgba(40, 40, 50, 0.95);
        border: 1px solid #3a3a4a;
        border-radius: 8px;
        padding: 10px;
      }
      
      .sidebar-title {
        color: #aaa;
        font-size: 11px;
        text-transform: uppercase;
        margin-bottom: 8px;
        padding-bottom: 4px;
        border-bottom: 1px solid #3a3a4a;
      }
      
      .sidebar-row {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 6px;
      }
      
      .sidebar-row input[type="number"] {
        width: 60px;
        background: #2a2a3a;
        border: 1px solid #3a3a4a;
        border-radius: 4px;
        color: #fff;
        padding: 4px;
      }
      
      .sidebar-row label {
        color: #ccc;
      }
      
      .entity-type-btn {
        width: 100%;
        margin-bottom: 4px;
        text-align: left;
      }
      
      .editor-properties {
        position: absolute;
        top: 50px;
        right: 10px;
        width: 220px;
        background: rgba(40, 40, 50, 0.95);
        border: 1px solid #3a3a4a;
        border-radius: 8px;
        padding: 10px;
        max-height: calc(100vh - 120px);
        overflow-y: auto;
      }
      
      .properties-title {
        color: #aaa;
        font-size: 11px;
        text-transform: uppercase;
        margin-bottom: 10px;
        padding-bottom: 4px;
        border-bottom: 1px solid #3a3a4a;
      }
      
      .properties-content {
        color: #ccc;
      }
      
      .no-selection, .multi-selection {
        color: #888;
        font-style: italic;
        text-align: center;
        padding: 20px 0;
      }
      
      .property-row {
        display: flex;
        align-items: center;
        margin-bottom: 6px;
      }
      
      .property-label {
        width: 80px;
        color: #aaa;
        font-size: 11px;
      }
      
      .property-input {
        flex: 1;
        background: #2a2a3a;
        border: 1px solid #3a3a4a;
        border-radius: 4px;
        color: #fff;
        padding: 4px 6px;
        font-size: 12px;
      }
      
      .property-input[type="checkbox"] {
        width: 16px;
        height: 16px;
      }
      
      .property-input[type="color"] {
        padding: 0;
        height: 24px;
        cursor: pointer;
      }
      
      .editor-catalog {
        position: absolute;
        top: 50px;
        left: 180px;
        width: 200px;
        background: rgba(40, 40, 50, 0.95);
        border: 1px solid #3a3a4a;
        border-radius: 8px;
        padding: 10px;
        max-height: calc(100vh - 120px);
        overflow-y: auto;
      }
      
      .catalog-title {
        color: #aaa;
        font-size: 11px;
        text-transform: uppercase;
        margin-bottom: 10px;
        padding-bottom: 4px;
        border-bottom: 1px solid #3a3a4a;
      }
      
      .catalog-category {
        color: #888;
        font-size: 10px;
        text-transform: uppercase;
        margin: 8px 0 4px;
      }
      
      .catalog-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 4px;
      }
      
      .catalog-item {
        background: #3a3a4a;
        border: 1px solid #4a4a5a;
        border-radius: 4px;
        padding: 8px 4px;
        text-align: center;
        cursor: pointer;
        transition: all 0.15s;
      }
      
      .catalog-item:hover {
        background: #4a4a5a;
        border-color: #5a5a6a;
      }
      
      .catalog-item.selected {
        background: #4a6a4a;
        border-color: #5a8a5a;
      }
      
      .catalog-item-icon {
        font-size: 20px;
        margin-bottom: 4px;
      }
      
      .catalog-item-name {
        color: #ccc;
        font-size: 10px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      
      .no-models {
        color: #888;
        font-style: italic;
        text-align: center;
        padding: 20px 0;
      }
      
      .editor-statusbar {
        position: absolute;
        bottom: 0;
        left: 0;
        right: 0;
        height: 24px;
        background: linear-gradient(to bottom, #3a3a4a, #2a2a3a);
        border-top: 1px solid #1a1a2a;
        display: flex;
        align-items: center;
        padding: 0 12px;
        color: #999;
        font-size: 11px;
        gap: 20px;
      }
      
      .status-text {
        flex: 1;
      }
    `;
    document.head.appendChild(style);
  }
}
