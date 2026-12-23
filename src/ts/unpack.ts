
import compression_module from "../compiled/grib_compression";
import {Grib2CompressionModule} from "../compiled/grib_compression";
let compression: Grib2CompressionModule | null = null;

const return_types = {
    8: Uint8Array,
    16: Uint16Array,
    32: Uint32Array
}

let wasm_url: string | null = null;

function setWASMURL(url: string) {
    wasm_url = url;
}

function locateFile(name: string) {
    if (wasm_url === null) {
        return new URL(name, import.meta.url).href;
    }
    return wasm_url;
}

async function pngDecoder(compressed: Uint8Array, bit_depth: 8, expected_size: number) : Promise<Uint8Array>;
async function pngDecoder(compressed: Uint8Array, bit_depth: 16, expected_size: number) : Promise<Uint16Array>;
async function pngDecoder(compressed: Uint8Array, bit_depth: 32, expected_size: number) : Promise<Uint32Array>;
async function pngDecoder(compressed: Uint8Array, bit_depth: 8 | 16 | 32, expected_size: number) : Promise<Uint8Array | Uint16Array | Uint32Array> {
    if (compression === null) {
        compression = await compression_module({locateFile: locateFile});
    }

    if (!(bit_depth in return_types)) {
        throw `bit_depth ${bit_depth} is not supported`;
    }

    const png_decoder = compression.cwrap('decode_png', 'number', ['number', 'number', 'number', 'number', 'number', 'number']);

    const width_ = compression._malloc(4);
    const height_ = compression._malloc(4);
    const bit_depth_ = compression._malloc(4);
    const compressed_ = compression._malloc(compressed.length);
    const decompressed_ = compression._malloc(expected_size * bit_depth / 8);

    compression.setValue(bit_depth_, bit_depth, 'i32');
    compressed.forEach((v, i) => compression.setValue(compressed_ + i, v, 'i8'));

    const png_status = png_decoder(compressed_, width_, height_, decompressed_, bit_depth_, expected_size);

    let decompressed;

    if (png_status == 0) {
        decompressed = new return_types[bit_depth](expected_size);

        for (let i = 0; i < expected_size; i++) {
            let raw_grid_val = compression.getValue(decompressed_ + i * bit_depth / 8, `i${bit_depth}`);

            // Swap byte order. Maybe have the C code do this.
            if (bit_depth == 16)
                raw_grid_val = ((raw_grid_val & 0xff) << 8) | ((raw_grid_val >> 8) & 0xff); 
            else if (bit_depth == 32)
                raw_grid_val = ((raw_grid_val & 0xff) << 24) | ((raw_grid_val & 0xff00) << 8) | ((raw_grid_val >> 8) & 0xff00) | ((raw_grid_val >> 24) & 0xff);
            
            decompressed[i] = raw_grid_val;
        }
    }

    compression._free(compressed_);
    compression._free(decompressed_);
    compression._free(width_);
    compression._free(height_);
    compression._free(bit_depth_);

    if (png_status != 0) {
        throw `png decoder encountered an error: ${png_status}`;
    }

    return decompressed;
}

async function jpegDecoder(compressed: Uint8Array, expected_size: number) : Promise<Uint32Array> {
    if (compression === null) {
        compression = await compression_module({locateFile: locateFile});
    }

    const bit_depth = 32;

    const jpeg_decoder = compression.cwrap('decode_jpeg2000', 'number', ['number', 'number', 'number']);

    const compressed_ = compression._malloc(compressed.length);
    const decompressed_ = compression._malloc(expected_size * bit_depth / 8);

    compressed.forEach((v, i) => compression.setValue(compressed_ + i, v, 'i8'));

    const jpeg_status = jpeg_decoder(compressed_, compressed.length, decompressed_);

    let decompressed;

    if (jpeg_status == 0) {
        decompressed = new return_types[bit_depth](expected_size);

        for (let i = 0; i < expected_size; i++) {
            decompressed[i] = compression.getValue(decompressed_ + i * bit_depth / 8, `i${bit_depth}`);
        }
    }

    compression._free(compressed_);
    compression._free(decompressed_);

    if (jpeg_status != 0) {
        throw `jpeg decoder encountered an error: ${jpeg_status}`;
    }

    return decompressed;
}

async function complexPackingDecoder(compressed: Uint8Array, expected_size: number, nbits: number, n_groups: number,
    group_split_method: number, missing_val_method: number, ref_group_width: number, nbit_group_width: number,
    ref_group_length: number, group_length_factor: number, len_last: number,
    nbits_group_len: number, packed_size: number) {

    if (compression === null) {
        compression = await compression_module({locateFile: locateFile});
    }

    const csd_decoder = compression.cwrap('unpk_complex', 'number', ['number', 'number', 'number', 'number', 'number', 'number', 'number', 
        'number', 'number', 'number', 'number', 'number', 'number', 'number']);
    const bit_depth = 32;

    const compressed_ = compression._malloc(compressed.length);
    const decompressed_ = compression._malloc(expected_size * bit_depth / 8);

    compressed.forEach((v, i) => compression.setValue(compressed_ + i, v, 'i8'));

    const decode_status = csd_decoder(
        expected_size,
        nbits,
        n_groups,
        group_split_method,
        missing_val_method,
        ref_group_width,
        nbit_group_width,
        ref_group_length,
        group_length_factor,
        len_last,
        nbits_group_len,
        packed_size, compressed_, decompressed_);

    let decompressed;

    if (decode_status == 0) {
        decompressed = new Uint32Array(expected_size);

        for (let i = 0; i < expected_size; i++) {
            decompressed[i] = compression.getValue(decompressed_ + i * bit_depth / 8, `i${bit_depth}`);
        }
    }

    compression._free(compressed_);
    compression._free(decompressed_);

    if (decode_status != 0) {
        throw `Complex packing decoder encountered an error: ${decode_status}`;
    }

    return decompressed;
}

async function complexSDPackingDecoder(compressed: Uint8Array, expected_size: number, nbits: number, n_groups: number,
    group_split_method: number, missing_val_method: number, ref_group_width: number, nbit_group_width: number,
    ref_group_length: number, group_length_factor: number, len_last: number,
    nbits_group_len: number, packed_size: number, sd_order: number, extra_octets: number) {

    if (compression === null) {
        compression = await compression_module({locateFile: locateFile});
    }

    const csd_decoder = compression.cwrap('unpk_sd_complex', 'number', ['number', 'number', 'number', 'number', 'number', 'number', 'number', 
        'number', 'number', 'number', 'number', 'number', 'number', 'number', 'number', 'number']);
    const bit_depth = 32;

    const compressed_ = compression._malloc(compressed.length);
    const decompressed_ = compression._malloc(expected_size * bit_depth / 8);

    compressed.forEach((v, i) => compression.setValue(compressed_ + i, v, 'i8'));

    const decode_status = csd_decoder(
        expected_size,
        nbits,
        n_groups,
        group_split_method,
        missing_val_method,
        ref_group_width,
        nbit_group_width,
        ref_group_length,
        group_length_factor,
        len_last,
        nbits_group_len,
        packed_size, sd_order, extra_octets, compressed_, decompressed_);

    let decompressed;

    if (decode_status == 0) {
        decompressed = new Uint32Array(expected_size);

        for (let i = 0; i < expected_size; i++) {
            decompressed[i] = compression.getValue(decompressed_ + i * bit_depth / 8, `i${bit_depth}`);
        }
    }

    compression._free(compressed_);
    compression._free(decompressed_);

    if (decode_status != 0) {
        throw `Complex/spatial differencing packing decoder encountered an error: ${decode_status}`;
    }

    return decompressed;
}

async function applyBitmap(bitmap: Uint8Array, data: Float32Array, expected_size: number) {
    if (compression === null) {
        compression = await compression_module({locateFile: locateFile});
    }

    const bitmap_decoder = compression.cwrap('apply_bitmap', 'number', ['number', 'number', 'number', 'number']);

    const bitmap_ = compression._malloc(bitmap.byteLength);
    bitmap.forEach((v, i) => compression.setValue(bitmap_ + i, v, 'i8'));

    const data_input_ = compression._malloc(data.byteLength);
    data.forEach((v, i) => compression.setValue(data_input_ + i * 4, v, 'float'));

    const data_output_ = compression._malloc(expected_size * 4);

    bitmap_decoder(bitmap_, data_input_, data_output_, expected_size);

    const data_output = new Float32Array(expected_size);

    for (let i = 0; i < expected_size; i++) {
        data_output[i] = compression.getValue(data_output_ + i * 4, 'float');
    }

    compression._free(bitmap_);
    compression._free(data_input_);
    compression._free(data_output_);

    return data_output;
}

export {pngDecoder, jpegDecoder, complexPackingDecoder, complexSDPackingDecoder, applyBitmap, setWASMURL};