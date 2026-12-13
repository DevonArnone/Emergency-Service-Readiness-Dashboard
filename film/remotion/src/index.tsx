import '@fontsource-variable/ibm-plex-sans'
import '@fontsource/ibm-plex-mono/400.css'
import React from 'react'
import { Composition, continueRender, delayRender, registerRoot } from 'remotion'
import { Film } from './Film'
import { DURATION, FPS } from './timeline'

// Hold every frame until the fonts have loaded, so no frame renders in a fallback face.
const fonts = delayRender('fonts')
document.fonts.ready.then(() => continueRender(fonts))

const Root: React.FC = () => (
  <Composition id="AegisFilm" component={Film} durationInFrames={DURATION} fps={FPS} width={1920} height={1080} />
)

registerRoot(Root)
