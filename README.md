# MessWise

MessWise helps campus dining teams plan meals, log reported food waste, and track follow-up actions. The React and TypeScript frontend runs on AWS Amplify, with a private workspace backed by Amazon Cognito, API Gateway, AWS Lambda, DynamoDB, and S3.

**[Open the live app](https://pilot.d3b3z2kcn310jh.amplifyapp.com)** · Opens in a clearly labelled sample workspace. The private AWS workspace needs an administrator-created Cognito account.

![MessWise overview with the meal planner, sample waste metrics, and recent entries](docs/messwise-overview.png)

*The live demo opens with fictional sample data.*

## Architecture

```mermaid
flowchart LR
  Browser[React app on Amplify Hosting] --> Cognito[Amazon Cognito]
  Browser --> API[API Gateway HTTP API]
  API --> Lambda[AWS Lambda]
  Lambda --> DB[DynamoDB records]
  Lambda --> S3[Private S3 photos]
  Browser -->|Signed upload and retrieval| S3
  Lambda --> Logs[CloudWatch logs]
  Lambda -.->|Optional scoring; access blocked| Bedrock[Amazon Bedrock / Nova Lite]
```

CloudFormation defines the backend. DynamoDB transactions reserve one daily record per user and date, and version checks reject stale updates. The API authorizes reads and writes against the signed-in user's identity and issues short-lived presigned URLs for private photos.

## What has been verified

- **Working AWS path:** On 11 October 2026, 13 live API checks covered sign-in, record save and reload, user isolation, private photo upload and retrieval, and locked paired-photo human reviews. The frontend is hosted on Amplify; authenticated records live in DynamoDB and photos in private S3.
- **Small field sample:** One participant supplied and confirmed seven daily weights for one mess, 5–11 October 2026: **603 kg total** and **86.1 kg/day**. Two after-eating photos from different students are attached to the 8 October record. The separately reported **87 kg daily total** is not attributed to those plates or to lunch.
- **Limits:** Waste composition and covered meals are unconfirmed. The original source notices, before-eating plate photos, plate weights, staff intervention, and follow-up measurements have not been collected. No waste reduction or model accuracy is claimed.
- **AI status:** Bedrock reports `NOT_AUTHORIZED`; a direct Converse request returned `ValidationException: Operation not allowed`. Paired-photo scoring has not run successfully in the deployment. The tracker and human-review flow remain usable.

## Plan and close a service

From **Today’s service**, open the meal planner, pick a meal and date, then publish the menu, diners and cooked quantities. A cook can reopen the plan and use **Record actual meal** to enter the headcount and any measured leftovers or stockouts. Forecast details and recurring menus are optional.

The attendance forecast weights prior services by recency, weekday, and menu similarity. Its walk-forward evaluation compares mean absolute error against a median of recent attendance using only data available before each evaluated meal.

Device backups in **Data & AWS** include photos, published plans, recurring menus, meal actuals, daily records and plate reviews. Restore into an empty device workspace. Shared kitchen accounts require the updated API and a kitchen group as described in the [deployment guide](docs/AWS_DEPLOYMENT.md#shared-kitchen-setup).

## What the app does

- Logs a reported daily weight alongside menu, coverage, waste scope, source photos, and notes.
- Shows daily trends and supports action status, follow-up notes, and JSON export.
- Offers three clearly separated workspaces: fictional sample data, device-local data, and a private AWS account.
- Stores before/after plate pairs and two independent human reviews for a future small evaluation. These visual ratings never become gram estimates.

The [dated Food Court 2 menu snapshot](src/data/weekly-menu.json) helps fill entries for 5–11 October 2026; users can correct substitutions. A menu does not establish what caused waste. Per-meal figures appear only when actual meal servings for the same coverage are supplied; enrolled-student counts are not used as that denominator.

## Run locally

Use Node.js 22 or later and npm:

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. Device-local records and photos stay in that browser and disappear if its site data is cleared.

```sh
npm test
npm ci --prefix backend
npm run test:backend
npm run build
```

[GitHub Actions CI](.github/workflows/ci.yml) runs the frontend tests, backend tests, and production build on pushes and pull requests. It does not deploy to AWS. To package a separate AWS workspace, run `npm run package:aws` and follow the [deployment guide](docs/AWS_DEPLOYMENT.md).

## Further detail

- [AWS deployment and validation](docs/AWS_DEPLOYMENT.md)
- [Plate-pilot protocol and evaluation criteria](docs/PLATE_PILOT.md)
- [Dependency, asset, and menu credits](THIRD_PARTY_NOTICES.md)
- [Hackathon submission writeup](docs/SUBMISSION.md)
