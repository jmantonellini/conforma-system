---
name: audios-romi
description: Transcribe audios de Romi (WhatsApp), revisa lo que pide contra el sistema y prepara la respuesta. Usar cuando el usuario adjunte audios o diga que Romi mandó audios.
---

# Audios de Romi

1. Transcribí en local, sin subir el audio a ningún lado. Convertí en el scratchpad y transcribí en orden cronológico:

   ```bash
   ffmpeg -loglevel error -y -i "audio.ogg" -ar 16000 -ac 1 audio.wav
   whisper-cli -m ~/.cache/whisper-cpp/ggml-large-v3-turbo-q5_0.bin -l es -f audio.wav -nt
   ```

2. Interpretá: "el sistema" es Manager; "el francés" es BBVA. Los nombres propios suelen salir mal transcriptos: marcá los dudosos.
3. Por cada pedido, antes de proponer algo, revisá si ya existe en el sistema y si su rol puede usarlo. No acomodes el sistema a la costumbre de Conforma: se va a vender a otras empresas.
4. Respondé al usuario en inglés: qué dijo, qué ya existe, qué falta y qué hay que preguntarle.
5. Si hace falta un mensaje para Romi, escribilo en español rioplatense (voseo), corto y sin jerga. No lo envíes.
6. Guardá en memoria solo decisiones y datos nuevos que no estén en el código.
