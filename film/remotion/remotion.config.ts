import { Config } from '@remotion/cli/config'
import path from 'node:path'

// film/stage holds what the film is built from: Blender plates, real UI captures and the brand mark.
Config.setPublicDir(path.join(process.cwd(), '..', 'stage'))
Config.setVideoImageFormat('png')
Config.setCodec('h264')
Config.setCrf(14)
Config.setPixelFormat('yuv420p')
