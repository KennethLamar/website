import type { LocalImageService } from 'astro';
import baseSharpService, {
  type SharpImageServiceConfig,
  resolveSharpEncoderOptions,
} from 'astro/assets/services/sharp';
import sharp, {
  type AvifOptions,
  type FormatEnum,
  type JpegOptions,
  type Metadata,
  type PngOptions,
  type ResizeOptions,
  type WebpOptions,
} from 'sharp';

const fitMap: Record<string, ResizeOptions['fit']> = {
  fill: 'fill',
  contain: 'inside',
  cover: 'cover',
  none: 'outside',
  'scale-down': 'inside',
  outside: 'outside',
  inside: 'inside',
};

/**
 * Custom Sharp image service wrapping Astro's default Sharp service to preserve
 * embedded ICC color profiles (e.g. Apple Display P3 and calibrated wide-gamut
 * astrophotography profiles) on generated AVIF, WebP, and JPEG derivatives.
 * Note: `.keepIccProfile()` retains only the ICC color profile — EXIF/GPS/XMP
 * metadata continues to be stripped on every generated derivative.
 */
const p3ImageService: LocalImageService<SharpImageServiceConfig> = {
  validateOptions: baseSharpService.validateOptions,
  getURL: baseSharpService.getURL,
  parseURL: baseSharpService.parseURL,
  getHTMLAttributes: baseSharpService.getHTMLAttributes,
  getSrcSet: baseSharpService.getSrcSet,
  getRemoteSize: baseSharpService.getRemoteSize,

  async transform(inputBuffer, transformOptions, config, logger) {
    const transform = transformOptions as Record<string, unknown> & {
      src: string;
      format?: string;
      width?: number;
      height?: number;
      fit?: string;
      position?: string;
      background?: string;
      quality?: number | string;
    };

    if (transform.format === 'svg') {
      return baseSharpService.transform(inputBuffer, transformOptions, config, logger);
    }

    const serviceConfig = (config.service.config ?? {}) as SharpImageServiceConfig;
    const kernel = serviceConfig.kernel;

    let inputMeta: Metadata | undefined;
    try {
      inputMeta = await sharp(inputBuffer, {
        failOn: 'none',
        limitInputPixels: serviceConfig.limitInputPixels,
      }).metadata();
    } catch {
      return baseSharpService.transform(inputBuffer, transformOptions, config, logger);
    }

    const inputFormat = inputMeta.format as string | undefined;
    if (!inputFormat || inputFormat === 'svg') {
      return baseSharpService.transform(inputBuffer, transformOptions, config, logger);
    }

    const outputFormat =
      transform.format ??
      (inputFormat === 'jpeg' || inputFormat === 'jpg'
        ? 'jpeg'
        : inputFormat === 'png'
          ? 'png'
          : inputFormat === 'webp'
            ? 'webp'
            : inputFormat === 'avif' || inputFormat === 'heif'
              ? 'avif'
              : 'webp');

    const pipeline = sharp(inputBuffer, {
      failOn: 'none',
      pages: -1,
      limitInputPixels: serviceConfig.limitInputPixels,
    });

    // Adjust orientation from EXIF before stripping EXIF metadata.
    pipeline.rotate();

    if (transform.width && transform.height) {
      const fit = transform.fit ? (fitMap[transform.fit] ?? 'inside') : undefined;
      pipeline.resize({
        width: Math.round(transform.width),
        height: Math.round(transform.height),
        kernel,
        fit,
        position: transform.position,
        withoutEnlargement: true,
      });
    } else if (transform.height && !transform.width) {
      pipeline.resize({
        height: Math.round(transform.height),
        withoutEnlargement: true,
        kernel,
      });
    } else if (transform.width) {
      pipeline.resize({
        width: Math.round(transform.width),
        withoutEnlargement: true,
        kernel,
      });
    }

    if (transform.background) {
      pipeline.flatten({ background: transform.background });
    }

    // Preserve wide-gamut ICC profiles (Display P3 / calibrated RGB) without EXIF/GPS.
    pipeline.keepIccProfile();

    const encoderOptions = resolveSharpEncoderOptions(
      {
        format: outputFormat as never,
        quality: transform.quality as never,
      },
      inputFormat,
      serviceConfig
    );

    if (outputFormat === 'webp') {
      pipeline.webp(encoderOptions as WebpOptions);
    } else if (outputFormat === 'png') {
      pipeline.png(encoderOptions as PngOptions);
    } else if (outputFormat === 'avif') {
      pipeline.avif(encoderOptions as AvifOptions);
    } else if (outputFormat === 'jpeg' || outputFormat === 'jpg') {
      pipeline.jpeg(encoderOptions as JpegOptions);
    } else {
      pipeline.toFormat(outputFormat as keyof FormatEnum, encoderOptions);
    }

    let data: Buffer;
    try {
      data = await pipeline.toBuffer();
    } catch {
      return baseSharpService.transform(inputBuffer, transformOptions, config, logger);
    }

    const needsCopy = 'buffer' in data && data.buffer instanceof SharedArrayBuffer;
    return {
      data: needsCopy ? new Uint8Array(data) : data,
      format: outputFormat as 'webp' | 'png' | 'avif' | 'jpeg' | 'jpg',
    };
  },
};

export default p3ImageService;
