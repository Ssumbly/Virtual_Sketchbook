/** Each setting runs from -100 to 100; 0 leaves the drawing as it is. */
export interface Adjustments {
  exposure: number;
  contrast: number;
  saturation: number;
  warmth: number;
}

export const UNADJUSTED: Adjustments = { exposure: 0, contrast: 0, saturation: 0, warmth: 0 };
export const SETTINGS = ["exposure", "contrast", "saturation", "warmth"] as const;
export type Setting = (typeof SETTINGS)[number];

export const isAdjusted = (adjust: Adjustments) => SETTINGS.some((key) => adjust[key] !== 0);

const VERTEX = `#version 300 es
in vec2 corner;
out vec2 uv;
void main() {
  uv = vec2(corner.x + 1.0, 1.0 - corner.y) / 2.0;
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

// A grey wash is stored as see-through black, so changing the stored color alone would do nothing.
// Instead: put the drawing on white, adjust that, and take the white back out. Every step leaves
// pure white alone, so bare paper stays bare at any setting.
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 result;
uniform sampler2D image;
uniform vec4 settings; // exposure, contrast, saturation, warmth from -1 to 1
uniform bool sheet; // the whole sheet was kept, so there is no paper to protect

const float PIVOT = 0.8; // high, so contrast strengthens pencil lines instead of fading them

float darkest(vec3 c) { return min(c.r, min(c.g, c.b)); }

void main() {
  vec4 source = texture(image, uv);
  vec3 c = clamp(source.rgb + 1.0 - source.a, 0.0, 1.0);
  float ink = 1.0 - darkest(c);

  c = pow(c, vec3(exp2(-1.2 * settings.x)));

  if (settings.y > 0.0) {
    float g = 1.0 + 1.5 * settings.y;
    vec3 low = PIVOT * pow(c / PIVOT, vec3(g));
    vec3 high = 1.0 - (1.0 - PIVOT) * pow((1.0 - c) / (1.0 - PIVOT), vec3(g));
    c = mix(low, high, step(PIVOT, c));
  } else {
    c = 1.0 - (1.0 - c) * (1.0 + 0.6 * settings.y);
  }

  float light = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = clamp(light + (c - light) * (1.0 + settings.z * (settings.z > 0.0 ? 1.5 : 1.0)), 0.0, 1.0);

  vec3 warm = 1.0 + settings.w * vec3(0.2, 0.03, -0.25);
  c = clamp(c * mix(vec3(1.0), warm, sheet ? 1.0 : smoothstep(0.0, 0.2, ink)), 0.0, 1.0);

  float alpha = sheet ? source.a : 1.0 - darkest(c);
  result = vec4(c - (1.0 - alpha), alpha);
}`;

/** Draws an adjusted image on a canvas, fast enough to follow a finger. */
export class AdjustRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;

  constructor(private readonly canvas: HTMLCanvasElement) {
    // The buffer is kept so the canvas can be read when saving.
    const gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true, antialias: false });
    if (!gl) throw new Error("WebGL 2 is not available");
    this.gl = gl;
    this.program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(this.program, shader);
    }
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS))
      throw new Error(`Shader failed: ${gl.getProgramInfoLog(this.program)}`);
    gl.useProgram(this.program);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(this.program, "corner");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, gl.NEAREST);
    for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE);
  }

  /** `bitmap` must have premultiplied alpha. */
  load(bitmap: ImageBitmap) {
    const { gl } = this;
    this.canvas.width = bitmap.width;
    this.canvas.height = bitmap.height;
    gl.viewport(0, 0, bitmap.width, bitmap.height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.uniform1i(gl.getUniformLocation(this.program, "sheet"), Number(isSheet(bitmap)));
  }

  draw({ exposure, contrast, saturation, warmth }: Adjustments) {
    const { gl } = this;
    const settings = gl.getUniformLocation(this.program, "settings");
    gl.uniform4f(settings, exposure / 100, contrast / 100, saturation / 100, warmth / 100);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

/** A cut-out always has see-through paper somewhere; a sheet that was kept whole has none. */
function isSheet(bitmap: ImageBitmap): boolean {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 24;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0, 24, 24);
  const { data } = ctx.getImageData(0, 0, 24, 24);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return false;
  return true;
}
