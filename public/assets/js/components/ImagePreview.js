/**
 * VendGuard - ImagePreview Component (ImagePreview.js)
 *
 * Secure image upload picker & validator (RNF-05).
 * - Enforces client-side 5 MB file size limit.
 * - Restricts formats strictly to JPG, JPEG, PNG, WEBP.
 * - Displays instant thumbnail preview and clear action.
 * - Preserves surrounding text form inputs in case of validation rejection (EARS 3.9).
 * - M46 / D3 / QA-10: tokens «Estudio Cálido», primitivas M45 y VgIcon con 0 hex y 0 emojis.
 */

import { VgIcon } from './VgIcon.js';

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ACCEPTED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export const ImagePreview = {
  name: 'ImagePreview',
  components: { VgIcon },
  props: {
    modelValue: {
      type: [Object, null], // File object or null
      default: null
    },
    maxSizeMb: {
      type: Number,
      default: 5
    }
  },
  emits: ['update:modelValue', 'error'],
  data() {
    return {
      previewUrl: null,
      errorMessage: '',
      isDragging: false,
      inputId: `image-upload-${Math.random().toString(36).substr(2, 9)}`
    };
  },
  watch: {
    modelValue(newVal) {
      if (!newVal) {
        this.clearPreview();
      }
    }
  },
  beforeUnmount() {
    this.revokePreview();
  },
  methods: {
    revokePreview() {
      if (this.previewUrl && this.previewUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(this.previewUrl);
        } catch (e) {
          // Ignore
        }
      }
    },
    clearPreview() {
      this.revokePreview();
      this.previewUrl = null;
      this.errorMessage = '';
    },
    validateAndEmit(file) {
      this.errorMessage = '';

      if (!file) {
        this.clearPreview();
        this.$emit('update:modelValue', null);
        return;
      }

      // 1. Validate file size (max 5 MB - RNF-05)
      const maxBytes = this.maxSizeMb * 1024 * 1024;
      if (file.size > maxBytes) {
        this.errorMessage = `La imagen seleccionada supera el límite máximo de ${this.maxSizeMb} MB (tamaño: ${(file.size / (1024 * 1024)).toFixed(1)} MB).`;
        this.$emit('error', this.errorMessage);
        return;
      }

      // 2. Validate MIME type
      if (!ACCEPTED_MIME_TYPES.includes(file.type.toLowerCase())) {
        this.errorMessage = 'Formato de imagen no permitido. Solo se aceptan archivos .jpg, .jpeg, .png y .webp.';
        this.$emit('error', this.errorMessage);
        return;
      }

      // 3. Generate preview URL
      this.revokePreview();
      if (typeof URL !== 'undefined' && URL.createObjectURL && typeof Blob !== 'undefined' && file instanceof Blob) {
        try {
          this.previewUrl = URL.createObjectURL(file);
        } catch (e) {
          // ObjectURL not supported or invalid blob
        }
      }

      this.$emit('update:modelValue', file);
    },
    onFileInputChange(event) {
      const file = event.target.files?.[0] || null;
      this.validateAndEmit(file);
      // Reset input value so re-selecting same file triggers change
      event.target.value = '';
    },
    onDrop(event) {
      this.isDragging = false;
      const file = event.dataTransfer?.files?.[0] || null;
      this.validateAndEmit(file);
    },
    removeImage() {
      this.clearPreview();
      this.$emit('update:modelValue', null);
    }
  },
  template: `
    <div class="vg-image-preview-container" style="margin-bottom: var(--spacing-base);">
      <!-- Hidden file input -->
      <input
        :id="inputId"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        style="display: none;"
        @change="onFileInputChange"
      />

      <!-- Drop zone & Selector (when no image selected) -->
      <div
        v-if="!modelValue || !previewUrl"
        class="vg-modal-section"
        :style="{
          border: isDragging ? '2px dashed var(--color-primary)' : '2px dashed var(--color-hairline-soft)',
          backgroundColor: isDragging ? 'var(--color-surface-1)' : 'var(--color-surface-card)',
          padding: 'var(--spacing-base)',
          textAlign: 'center',
          cursor: 'pointer',
          transition: 'border-color 0.15s ease, background-color 0.15s ease'
        }"
        @dragover.prevent="isDragging = true"
        @dragleave.prevent="isDragging = false"
        @drop.prevent="onDrop"
        @click="$el.querySelector('#' + inputId).click()"
      >
        <VgIcon name="camera" size="lg" />
        <div style="font-family: var(--font-body); font-size: var(--font-size-body-sm); font-weight: 600; color: var(--color-ink-secondary); margin-top: var(--spacing-xs);">
          Adjuntar fotografía de la avería <span style="font-size: var(--font-size-caption); color: var(--color-ink-muted);">(opcional)</span>
        </div>
        <div class="vg-inline-note" style="margin-top: var(--spacing-sm); font-size: var(--font-size-caption);">
          Arrastra una imagen o pulsa aquí · Máximo 5 MB (JPG, PNG o WebP)
        </div>
      </div>

      <!-- Preview Mode (when image is selected) -->
      <div
        v-else
        class="vg-modal-section"
        style="display: flex; align-items: center; justify-content: space-between; gap: var(--spacing-md);"
      >
        <div style="display: flex; align-items: center; gap: var(--spacing-sm); min-width: 0;">
          <img
            :src="previewUrl"
            alt="Vista previa de fotografía de avería"
            style="width: 48px; height: 48px; object-fit: cover; border-radius: var(--radius-badge); border: 1px solid var(--color-hairline);"
          />
          <div style="min-width: 0;">
            <div style="font-family: var(--font-body); font-size: var(--font-size-caption); font-weight: 600; color: var(--color-ink); text-overflow: ellipsis; overflow: hidden; white-space: nowrap;">
              {{ modelValue.name }}
            </div>
            <div style="font-family: var(--font-body); font-size: var(--font-size-caption); color: var(--color-ink-muted);">
              {{ (modelValue.size / 1024).toFixed(0) }} KB · {{ modelValue.type }}
            </div>
          </div>
        </div>

        <button
          type="button"
          class="vg-btn vg-btn-danger-soft vg-btn-sm"
          @click.stop="removeImage"
          title="Eliminar foto seleccionada"
        >
          <VgIcon name="trash" size="sm" />
          <span>Quitar foto</span>
        </button>
      </div>

      <!-- Error message -->
      <div
        v-if="errorMessage"
        class="vg-inline-note"
        style="background-color: var(--color-error-bg); border-color: var(--color-error-border); color: var(--color-error-text); font-size: var(--font-size-caption); margin-top: var(--spacing-sm);"
        role="alert"
      >
        {{ errorMessage }}
      </div>
    </div>
  `
};

export default ImagePreview;
