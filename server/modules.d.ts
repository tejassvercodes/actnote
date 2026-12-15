// HTML files are bundled as plain text (see [[rules]] in wrangler.toml).
declare module '*.html' {
  const text: string
  export default text
}
