# Website face verification with our own engine

Website attendance checks liveness and identity on our own server instead of AWS Rekognition.
The mobile app still uses AWS. Enrolled photos stay in S3.

## How a check works

1. The server picks random steps: look straight, then three of turn left, turn right, move closer.
2. The website records 5 frames per step and uploads them. It makes no decision itself.
3. The server checks that the moves happened in the right order, that it is one person throughout, that it does not look like a print or screen, and that the person matches the enrolled photo.

A challenge works once. An employee gets 10 unfinished or failed attempts per 15 minutes.

## Models

They are pretrained open models, stored in `backend/models/face` with their licences. Daily training builds employee profiles on top of them.

| File | Purpose | Licence |
|---|---|---|
| `yunet.onnx` | finds the face | MIT |
| `sface.onnx` | recognises the person | Apache-2.0 |
| `fas_v2.onnx`, `fas_v1se.onnx` | detect prints and screens | Apache-2.0 |

## Code

In `src/services/biometric/local`:

- `faceRules.js`: the pass and fail rules
- `faceEngine.js`: runs the models
- `faceWorker.js`, `faceWorkerClient.js`: keep the work off the API thread, one check at a time
- `localFace.provider.js`: what the attendance services call

Test: `node src/tests/test_local_face_engine_flow.js`

## Daily training

Every night at 2 AM IST the server updates one face profile per employee:

1. New enrolled photos are converted to 128 numbers.
2. Each day's verified website attendance face is added if it is at least 0.55 similar to the enrolled photo.
3. The profile is the average of the enrolled photo and the latest 30 of those faces.

The recognition network does not change. Only numbers are stored, never attendance photos. Profiles are removed when an enrolment is revoked or replaced, or an employee leaves.

At attendance the face is compared with every profile. The signed-in employee must match, and no colleague may match better. On a mismatch the audit log records whose face it was, in `identified_as`.

- Run now: `npm run face:train`
- Last result: `SELECT * FROM face_training_runs ORDER BY id DESC LIMIT 1`
  - `unusablePhotos`: employees who need to enrol again
  - `lookAlikes`: possible double enrolments or relatives
- Code: `src/services/biometric/local/faceProfiles.js`, `src/jobs/faceTraining.job.js`

On public photos (335 checks, 1,179 people), profiles cut wrong refusals from 3.9% to 2.7%.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `FACE_ENGINE` | `local` | `aws` sends the website back to Rekognition |
| `FACE_LOCAL_MATCH_THRESHOLD` | 0.45 | similarity to the enrolled photo; higher is stricter |
| `FACE_LOCAL_SAME_PERSON_THRESHOLD` | 0.4 | similarity between the steps of one check |
| `FACE_LOCAL_REAL_THRESHOLD` | 0.3 | print and screen score; higher is stricter |
| `FACE_ENGINE_THREADS` | 2 | CPU threads per model |

## Measured accuracy

On 2,320 public photos (LFW), not on our employees:

| Match threshold | Right person refused | Wrong person accepted |
|---|---|---|
| 0.40 | 2.89% | 1 in 4,071 |
| **0.45** | **4.22%** | **1 in 35,829** |
| 0.50 | 7.44% | 1 in 268,715 |

The real threshold of 0.3 refuses 4.4% of these photos. It was tested against only two fake samples (scores 0.08 and 0.01), so its strength against real spoofing is not established.

## Known limits

- A virtual camera playing a deepfake is not reliably stopped.
- Tune the thresholds using the `[LOCAL FACE]` log lines from real staff.

## Deploying

1. Run `npm install` on the server; it adds `onnxruntime-node` and `sharp`.
2. Deploy `backend/models/face` (about 41 MB) with the code.
3. Deploy the backend before the website.
